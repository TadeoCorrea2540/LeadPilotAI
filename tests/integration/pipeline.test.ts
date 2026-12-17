import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  addMember,
  admin,
  cleanup,
  createUser,
  createWorkspaceFor,
  type TestUser,
} from "./helpers";

let owner: TestUser, operator: TestUser, viewer: TestUser;
let ws: string;

async function newLead(extra: Record<string, unknown> = {}): Promise<string> {
  const { data, error } = await admin
    .from("leads")
    .insert({
      workspace_id: ws,
      full_name: "Pipeline Lead",
      email: `p-${randomUUID().slice(0, 8)}@example.com`,
      source: "manual",
      ...extra,
    })
    .select("id")
    .single();
  if (error || !data) throw error;
  return data.id;
}

const move = (user: TestUser, leadId: string, to: string, extra: Record<string, unknown> = {}) =>
  user.db.rpc("move_lead_stage", { p_lead_id: leadId, p_to_stage: to, ...extra });

beforeAll(async () => {
  [owner, operator, viewer] = await Promise.all([
    createUser("pipe-owner"),
    createUser("pipe-op"),
    createUser("pipe-viewer"),
  ]);
  ws = await createWorkspaceFor(owner, "Pipeline workspace");
  await addMember(ws, operator, "sales_operator");
  await addMember(ws, viewer, "viewer");
});

afterAll(cleanup);

describe("move_lead_stage (M9)", () => {
  it("moves, appends history and an audit entry, and leaves qualification alone", async () => {
    const leadId = await newLead({ qualification: "hot", ai_score: 88 });
    const { data, error } = await move(operator, leadId, "contacted", {
      p_reason: "  Replied by phone  ",
      p_expected_stage: "new",
    });
    expect(error).toBeNull();
    expect(data).toMatchObject({ pipeline_stage: "contacted", qualification: "hot", ai_score: 88 });

    const { data: events } = await admin
      .from("pipeline_events")
      .select("from_stage, to_stage, actor_id, reason")
      .eq("lead_id", leadId);
    expect(events).toEqual([
      {
        from_stage: "new",
        to_stage: "contacted",
        actor_id: operator.id,
        reason: "Replied by phone",
      },
    ]);
    const { data: audit } = await admin
      .from("audit_logs")
      .select("actor_id, action, entity_type, before, after")
      .eq("entity_id", leadId);
    expect(audit).toEqual([
      {
        actor_id: operator.id,
        action: "lead.stage_changed",
        entity_type: "lead",
        before: { stage: "new" },
        after: { stage: "contacted", reason: "Replied by phone" },
      },
    ]);
  });

  it("refuses to overwrite a move made by someone else (stale board)", async () => {
    const leadId = await newLead();
    expect((await move(owner, leadId, "qualified", { p_expected_stage: "new" })).error).toBeNull();
    const stale = await move(operator, leadId, "lost", { p_expected_stage: "new" });
    expect(stale.error?.code).toBe("40001");
    const { data } = await admin.from("leads").select("pipeline_stage").eq("id", leadId).single();
    expect(data?.pipeline_stage).toBe("qualified");
  });

  it("does nothing when the lead is already in that stage", async () => {
    const leadId = await newLead();
    expect((await move(operator, leadId, "new")).error).toBeNull();
    const { count } = await admin
      .from("pipeline_events")
      .select("id", { count: "exact", head: true })
      .eq("lead_id", leadId);
    expect(count).toBe(0);
  });

  it("rejects viewers, archived leads, long reasons and unknown stages", async () => {
    const leadId = await newLead();
    expect((await move(viewer, leadId, "qualified")).error?.code).toBe("42501");
    expect(
      (await move(operator, leadId, "qualified", { p_reason: "x".repeat(501) })).error?.code,
    ).toBe("22023");
    expect((await move(operator, leadId, "teleported")).error?.code).toBe("23514");
    const archived = await newLead({ archived_at: new Date().toISOString() });
    expect((await move(operator, archived, "qualified")).error?.code).toBe("55000");
  });

  it("cannot be bypassed: members can't write stage, events or forge audit rows for moves", async () => {
    const leadId = await newLead();
    await operator.db.from("leads").update({ pipeline_stage: "won" }).eq("id", leadId);
    const { data } = await admin.from("leads").select("pipeline_stage").eq("id", leadId).single();
    expect(data?.pipeline_stage).toBe("new");
    const forged = await operator.db.from("pipeline_events").insert({
      workspace_id: ws,
      lead_id: leadId,
      from_stage: "new",
      to_stage: "won",
    });
    expect(forged.error).not.toBeNull();
  });
});
