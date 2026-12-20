import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addMember,
  admin,
  anonymous,
  cleanup,
  createUser,
  createWorkspaceFor,
  seedWorkspace,
  TENANT_TABLES,
  type TestUser,
} from "./helpers";

/**
 * Tenant isolation: a member of workspace A must not be able to read, write,
 * or reference anything in workspace B — on every tenant table — and roles
 * below the required level cannot write.
 */

let ownerA: TestUser, ownerB: TestUser, viewerA: TestUser, operatorA: TestUser;
let wsA: string, wsB: string;
let seedA: Awaited<ReturnType<typeof seedWorkspace>>;
let seedB: Awaited<ReturnType<typeof seedWorkspace>>;

beforeAll(async () => {
  [ownerA, ownerB, viewerA, operatorA] = await Promise.all([
    createUser("owner-a"),
    createUser("owner-b"),
    createUser("viewer-a"),
    createUser("operator-a"),
  ]);
  wsA = await createWorkspaceFor(ownerA, "Workspace A");
  wsB = await createWorkspaceFor(ownerB, "Workspace B");
  await addMember(wsA, viewerA, "viewer");
  await addMember(wsA, operatorA, "sales_operator");
  [seedA, seedB] = await Promise.all([seedWorkspace(wsA), seedWorkspace(wsB)]);
  await admin
    .from("webhook_receipts")
    .insert({ workspace_id: wsB, source: "lead_webhook", idempotency_key: `rls-${wsB}` });
  await admin
    .from("notifications")
    .insert({ workspace_id: wsB, user_id: ownerB.id, type: "test", title: "B only" });
  const { data: chat } = await admin
    .from("agent_conversations")
    .insert({ workspace_id: wsB, user_id: ownerB.id, title: "B only" })
    .select("id")
    .single();
  await admin.from("agent_messages").insert({
    workspace_id: wsB,
    conversation_id: chat!.id,
    sequence: 0,
    role: "user",
    content: [{ type: "text", text: "B only" }],
  });
  await admin.from("agent_tool_calls").insert({
    workspace_id: wsB,
    conversation_id: chat!.id,
    user_id: ownerB.id,
    tool_use_id: "toolu_b",
    tool_name: "list_leads",
    status: "succeeded",
  });
});

afterAll(cleanup);

describe("cross-workspace reads", () => {
  it.each(TENANT_TABLES)("owner of A sees no rows of B in %s", async (table) => {
    const { data, error } = await ownerA.db
      .from(table)
      .select("workspace_id")
      .eq("workspace_id", wsB);
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it.each(TENANT_TABLES)(
    "owner of A only ever receives workspace A rows from %s",
    async (table) => {
      const { data, error } = await ownerA.db.from(table).select("workspace_id");
      expect(error).toBeNull();
      expect((data ?? []).every((r) => r.workspace_id === wsA)).toBe(true);
    },
  );

  it("cannot see workspace B itself, or the demo template", async () => {
    const { data } = await ownerA.db.from("workspaces").select("id");
    expect(data?.map((w) => w.id)).toEqual([wsA]);
  });

  it("cannot read profiles of users outside shared workspaces", async () => {
    const { data } = await ownerA.db.from("profiles").select("id").eq("id", ownerB.id);
    expect(data).toEqual([]);
    const { data: teammates } = await ownerA.db.from("profiles").select("id").eq("id", viewerA.id);
    expect(teammates).toHaveLength(1);
  });

  it("anon role reads nothing", async () => {
    const { data, error } = await anonymous().from("leads").select("id");
    expect(data ?? []).toEqual([]);
    expect(error?.code).toBe("42501");
  });
});

describe("cross-workspace writes", () => {
  it("cannot update B's lead (zero rows affected)", async () => {
    const { data } = await ownerA.db
      .from("leads")
      .update({ full_name: "Hacked" })
      .eq("id", seedB.lead.id)
      .select();
    expect(data).toEqual([]);
    const { data: still } = await admin
      .from("leads")
      .select("full_name")
      .eq("id", seedB.lead.id)
      .single();
    expect(still?.full_name).toBe("Test Lead");
  });

  it("cannot insert a lead into B", async () => {
    const { error } = await ownerA.db
      .from("leads")
      .insert({ workspace_id: wsB, full_name: "X", email: "x@example.com", source: "manual" });
    expect(error?.code).toBe("42501");
  });

  it("cannot attach a lead in A to a company in B (composite FK)", async () => {
    const { error } = await ownerA.db.from("leads").insert({
      workspace_id: wsA,
      company_id: seedB.company.id,
      full_name: "X",
      email: "fk@example.com",
      source: "manual",
    });
    expect(error?.code).toBe("23503");
  });

  it("cannot run RPCs against B's records", async () => {
    const move = await ownerA.db.rpc("move_lead_stage", {
      p_lead_id: seedB.lead.id,
      p_to_stage: "lost",
    });
    // SECURITY DEFINER since M5: the lead is found, the membership check refuses.
    expect(move.error?.code).toBe("42501");
    const approve = await ownerA.db.rpc("approve_email_draft", {
      p_draft_id: seedB.draft.id,
      p_version: 1,
      p_content_hash: seedB.draft.content_hash,
    });
    expect(approve.error?.code).toBe("42501");
  });

  it("cannot add itself to B", async () => {
    const { error } = await ownerA.db
      .from("workspace_members")
      .insert({ workspace_id: wsB, user_id: ownerA.id, role: "viewer" });
    expect(error?.code).toBe("42501");
  });

  it("cannot delete B", async () => {
    await ownerA.db.from("workspaces").delete().eq("id", wsB);
    const { data } = await admin.from("workspaces").select("id").eq("id", wsB);
    expect(data).toHaveLength(1);
  });
});

describe("role enforcement inside a workspace", () => {
  it("viewer can read but not write", async () => {
    const read = await viewerA.db.from("leads").select("id").eq("workspace_id", wsA);
    expect(read.data?.length).toBeGreaterThan(0);

    const insert = await viewerA.db
      .from("leads")
      .insert({ workspace_id: wsA, full_name: "V", email: "v@example.com", source: "manual" });
    expect(insert.error?.code).toBe("42501");

    const update = await viewerA.db
      .from("leads")
      .update({ full_name: "V" })
      .eq("id", seedA.lead.id)
      .select();
    expect(update.data).toEqual([]);

    const move = await viewerA.db.rpc("move_lead_stage", {
      p_lead_id: seedA.lead.id,
      p_to_stage: "qualified",
    });
    expect(move.error?.code).toBe("42501");
  });

  it("viewer cannot read the audit log (admin only)", async () => {
    const { data } = await viewerA.db.from("audit_logs").select("id");
    expect(data).toEqual([]);
    const { data: forOwner } = await ownerA.db.from("audit_logs").select("id");
    expect(forOwner?.length).toBeGreaterThan(0);
  });

  it("sales operator can write leads but not settings, integrations or members", async () => {
    const insert = await operatorA.db
      .from("leads")
      .insert({ workspace_id: wsA, full_name: "Op", email: "op@example.com", source: "manual" })
      .select()
      .single();
    expect(insert.error).toBeNull();

    const settings = await operatorA.db
      .from("workspace_settings")
      .update({ default_tone: "direct" })
      .eq("workspace_id", wsA)
      .select();
    expect(settings.data).toEqual([]);

    const integration = await operatorA.db
      .from("integrations")
      .update({ status: "error" })
      .eq("workspace_id", wsA)
      .select();
    // Since M17 no member role may write integrations at all (the worker records tests).
    expect(integration.error?.code).toBe("42501");

    const promote = await operatorA.db
      .from("workspace_members")
      .update({ role: "admin" })
      .eq("user_id", operatorA.id)
      .select();
    expect(promote.data).toEqual([]);
  });

  it("sales operator cannot override an AI score (admin only)", async () => {
    const { error } = await operatorA.db.rpc("override_assessment", {
      p_assessment_id: seedA.assessment.id,
      p_score: 90,
      p_reason: "Confirmed budget on a call",
    });
    expect(error?.code).toBe("42501");
  });

  it("admins cannot grant or edit the owner role directly", async () => {
    await addMember(wsA, ownerB, "admin");
    const { error } = await ownerB.db
      .from("workspace_members")
      .update({ role: "owner" })
      .eq("workspace_id", wsA)
      .eq("user_id", ownerB.id);
    expect(error?.code).toBe("42501");
    const demote = await ownerB.db
      .from("workspace_members")
      .update({ role: "viewer" })
      .eq("workspace_id", wsA)
      .eq("user_id", ownerA.id)
      .select();
    expect(demote.data).toEqual([]);
    await admin.from("workspace_members").delete().eq("workspace_id", wsA).eq("user_id", ownerB.id);
  });

  it("append-only tables reject updates and deletes", async () => {
    for (const table of [
      "pipeline_events",
      "lead_assessments",
      "email_approvals",
      "audit_logs",
    ] as const) {
      const del = await ownerA.db.from(table).delete().eq("workspace_id", wsA).select();
      expect(del.data, `${table} delete`).toEqual([]);
    }
    const upd = await ownerA.db
      .from("lead_assessments")
      .update({ total_score: 100 })
      .eq("id", seedA.assessment.id)
      .select();
    expect(upd.data).toEqual([]);
  });

  it("service-only functions are not callable by users", async () => {
    const claim = await ownerA.db.rpc("claim_next_job", { p_worker: "test" });
    expect(claim.error?.code).toBe("42501");
    const purge = await ownerA.db.rpc("purge_expired_demo_workspaces", {});
    expect(purge.error?.code).toBe("42501");
  });
});
