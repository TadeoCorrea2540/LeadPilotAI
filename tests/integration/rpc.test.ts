import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import {
  addMember,
  admin,
  cleanup,
  createAnonymousUser,
  createUser,
  createWorkspaceFor,
  seedWorkspace,
  type TestUser,
} from "./helpers";

let owner: TestUser, operator: TestUser;
let ws: string;
let seed: Awaited<ReturnType<typeof seedWorkspace>>;

const SCORES = (s: [number, number, number, number, number]) => ({
  profile_fit: { score: s[0], max: 30, evidence: ["e"] },
  purchase_intent: { score: s[1], max: 25, evidence: ["e"] },
  business_need: { score: s[2], max: 20, evidence: ["e"] },
  budget_alignment: { score: s[3], max: 15, evidence: ["e"] },
  authority: { score: s[4], max: 10, evidence: ["e"] },
});

const assessmentArgs = (
  leadId: string,
  scores: ReturnType<typeof SCORES>,
  total: number,
  needsReview = false,
) => ({
  p_lead_id: leadId,
  p_category_scores: scores,
  p_total_score: total,
  p_needs_review: needsReview,
  p_confidence: "high",
  p_summary: "s",
  p_strengths: [],
  p_risks: [],
  p_missing_info: [],
  p_next_action: "n",
  p_prompt_version: "qualify/v1",
  p_model: "fixture",
  p_provider: "fixture",
  p_is_simulated: true,
});

beforeAll(async () => {
  [owner, operator] = await Promise.all([createUser("rpc-owner"), createUser("rpc-op")]);
  ws = await createWorkspaceFor(owner, "RPC workspace");
  await addMember(ws, operator, "sales_operator");
  seed = await seedWorkspace(ws);
});

afterAll(cleanup);

describe("create_workspace", () => {
  it("makes the caller owner and creates settings atomically", async () => {
    const { data: member } = await admin
      .from("workspace_members")
      .select("role")
      .eq("workspace_id", ws)
      .eq("user_id", owner.id)
      .single();
    expect(member?.role).toBe("owner");
    const { data: settings } = await admin
      .from("workspace_settings")
      .select("workspace_id")
      .eq("workspace_id", ws);
    expect(settings).toHaveLength(1);
  });

  it("rejects invalid names", async () => {
    const { error } = await owner.db.rpc("create_workspace", { p_name: "   " });
    expect(error?.code).toBe("22023");
  });
});

describe("record_assessment / override_assessment", () => {
  it("rejects a total that is not the sum of the categories", async () => {
    const { error } = await operator.db.rpc(
      "record_assessment",
      assessmentArgs(seed.lead.id, SCORES([30, 25, 20, 15, 10]), 99),
    );
    expect(error?.code).toBe("22023");
  });

  it("rejects a category score above its weight", async () => {
    const { error } = await operator.db.rpc(
      "record_assessment",
      assessmentArgs(seed.lead.id, SCORES([31, 25, 20, 15, 9]), 100),
    );
    expect(error?.code).toBe("22023");
  });

  it("stores the assessment and updates the lead's label from the total", async () => {
    const { data, error } = await operator.db.rpc(
      "record_assessment",
      assessmentArgs(seed.lead.id, SCORES([28, 22, 18, 10, 8]), 86),
    );
    expect(error).toBeNull();
    expect(data?.label).toBe("hot");
    const { data: lead } = await admin
      .from("leads")
      .select("ai_score, qualification")
      .eq("id", seed.lead.id)
      .single();
    expect(lead).toEqual({ ai_score: 86, qualification: "hot" });
  });

  it("needs_review overrides the label on the lead", async () => {
    await operator.db.rpc(
      "record_assessment",
      assessmentArgs(seed.lead.id, SCORES([28, 22, 18, 10, 8]), 86, true),
    );
    const { data: lead } = await admin
      .from("leads")
      .select("qualification")
      .eq("id", seed.lead.id)
      .single();
    expect(lead?.qualification).toBe("needs_review");
  });

  it("an admin override keeps the original assessment untouched", async () => {
    const { data, error } = await owner.db.rpc("override_assessment", {
      p_assessment_id: seed.assessment.id,
      p_score: 91,
      p_reason: "Budget confirmed on a call",
    });
    expect(error).toBeNull();
    expect(data?.kind).toBe("override");
    const { data: original } = await admin
      .from("lead_assessments")
      .select("total_score, kind")
      .eq("id", seed.assessment.id)
      .single();
    expect(original).toEqual({ total_score: 78, kind: "ai" });
    const { data: lead } = await admin
      .from("leads")
      .select("ai_score, score_overridden, qualification")
      .eq("id", seed.lead.id)
      .single();
    expect(lead).toEqual({ ai_score: 91, score_overridden: true, qualification: "hot" });
  });

  it("an override needs a real reason", async () => {
    const { error } = await owner.db.rpc("override_assessment", {
      p_assessment_id: seed.assessment.id,
      p_score: 50,
      p_reason: "meh",
    });
    expect(error?.code).toBe("22023");
  });
});

describe("email approval", () => {
  const hash = (subject: string, body: string) =>
    createHash("sha256").update(`${subject}\n${body}`, "utf8").digest("hex");

  it("the database hash matches the app's sha256(subject + \\n + body)", () => {
    expect(seed.draft.content_hash).toBe(hash("Hello", "Body text"));
  });

  it("operators cannot mark a draft approved directly", async () => {
    const { error } = await operator.db
      .from("email_drafts")
      .update({ status: "approved" })
      .eq("id", seed.draft.id);
    expect(error?.code).toBe("42501");
  });

  it("rejects approval of a stale version or hash", async () => {
    const stale = await operator.db.rpc("approve_email_draft", {
      p_draft_id: seed.draft.id,
      p_version: 1,
      p_content_hash: "0".repeat(64),
    });
    expect(stale.error?.code).toBe("40001");
  });

  it("approves, binds the lead's email as recipient, and editing revokes it", async () => {
    const approved = await operator.db.rpc("approve_email_draft", {
      p_draft_id: seed.draft.id,
      p_version: 1,
      p_content_hash: seed.draft.content_hash,
    });
    expect(approved.error).toBeNull();
    expect(approved.data?.recipient).toBe(seed.lead.email);

    const edited = await operator.db.rpc("edit_email_draft", {
      p_draft_id: seed.draft.id,
      p_expected_version: 1,
      p_subject: "Hello",
      p_body: "Changed body",
    });
    expect(edited.error).toBeNull();
    expect(edited.data).toMatchObject({
      version: 2,
      status: "pending_approval",
      content_hash: hash("Hello", "Changed body"),
    });

    const { data: decisions } = await admin
      .from("email_approvals")
      .select("decision, draft_version")
      .eq("draft_id", seed.draft.id)
      .order("created_at");
    expect(decisions?.map((d) => d.decision)).toEqual(["rejected", "approved", "revoked"]);

    // The old approval cannot be replayed against the new content.
    const replay = await operator.db.rpc("approve_email_draft", {
      p_draft_id: seed.draft.id,
      p_version: 1,
      p_content_hash: seed.draft.content_hash,
    });
    expect(replay.error?.code).toBe("40001");
  });

  it("an edit based on an old version is rejected", async () => {
    const { error } = await operator.db.rpc("edit_email_draft", {
      p_draft_id: seed.draft.id,
      p_expected_version: 1,
      p_subject: "Hi",
      p_body: "Other",
    });
    expect(error?.code).toBe("40001");
  });
});

describe("move_lead_stage", () => {
  it("moves the lead and appends history", async () => {
    const { data, error } = await operator.db.rpc("move_lead_stage", {
      p_lead_id: seed.lead.id,
      p_to_stage: "contacted",
      p_reason: "Replied",
    });
    expect(error).toBeNull();
    expect(data?.pipeline_stage).toBe("contacted");
    const { data: events } = await admin
      .from("pipeline_events")
      .select("from_stage, to_stage, actor_id")
      .eq("lead_id", seed.lead.id)
      .eq("to_stage", "contacted");
    expect(events).toEqual([{ from_stage: "new", to_stage: "contacted", actor_id: operator.id }]);
  });

  it("rejects unknown stages", async () => {
    const { error } = await operator.db.rpc("move_lead_stage", {
      p_lead_id: seed.lead.id,
      p_to_stage: "teleported",
    });
    expect(error?.code).toBe("23514");
  });
});

describe("book_appointment", () => {
  const start = new Date("2031-03-04T15:00:00Z");
  const end = new Date("2031-03-04T15:30:00Z");

  it("is idempotent on the key", async () => {
    const key = `book-${randomUUID()}`;
    const args = {
      p_lead_id: seed.lead.id,
      p_title: "Intro",
      p_starts_at: start.toISOString(),
      p_ends_at: end.toISOString(),
      p_timezone: "UTC",
      p_idempotency_key: key,
    };
    const first = await operator.db.rpc("book_appointment", args);
    const second = await operator.db.rpc("book_appointment", args);
    expect(first.error).toBeNull();
    expect(second.data?.id).toBe(first.data?.id);
    const { data: lead } = await admin
      .from("leads")
      .select("pipeline_stage")
      .eq("id", seed.lead.id)
      .single();
    expect(lead?.pipeline_stage).toBe("meeting_scheduled");
  });

  it("refuses an overlapping slot in the same workspace", async () => {
    const { error } = await operator.db.rpc("book_appointment", {
      p_lead_id: seed.lead.id,
      p_title: "Clash",
      p_starts_at: new Date(start.getTime() + 15 * 60_000).toISOString(),
      p_ends_at: new Date(end.getTime() + 15 * 60_000).toISOString(),
      p_timezone: "UTC",
      p_idempotency_key: `book-${randomUUID()}`,
    });
    expect(error?.code).toBe("23P01");
  });
});

describe("demo workspaces", () => {
  it("each anonymous visitor gets an isolated copy, and reset only touches their own", async () => {
    const [v1, v2] = [await createAnonymousUser(), await createAnonymousUser()];
    const ws1 = await v1.db.rpc("clone_demo_workspace");
    const ws2 = await v2.db.rpc("clone_demo_workspace");
    expect(ws1.error).toBeNull();
    expect(ws2.error).toBeNull();
    expect(ws1.data).not.toBe(ws2.data);

    const { count: leads1 } = await v1.db
      .from("leads")
      .select("id", { count: "exact", head: true });
    expect(leads1).toBe(50);
    const { data: visible } = await v1.db.from("workspaces").select("id, is_demo");
    expect(visible).toEqual([{ id: ws1.data, is_demo: true }]);

    // Visitor 1 changes their data, then resets.
    const { data: someLead } = await v1.db.from("leads").select("id").limit(1).single();
    await v1.db.from("leads").update({ full_name: "Edited by visitor 1" }).eq("id", someLead!.id);
    const reset = await v1.db.rpc("clone_demo_workspace");
    expect(reset.error).toBeNull();
    const { data: v1Workspaces } = await admin
      .from("workspaces")
      .select("id")
      .eq("created_by", v1.id);
    expect(v1Workspaces).toEqual([{ id: reset.data }]);
    const { count: edited } = await v1.db
      .from("leads")
      .select("id", { count: "exact", head: true })
      .eq("full_name", "Edited by visitor 1");
    expect(edited).toBe(0);

    // Visitor 2 is untouched.
    const { data: still } = await admin.from("workspaces").select("id").eq("id", ws2.data!);
    expect(still).toHaveLength(1);

    // Demo integrations are never reported as connected.
    const { data: integrations } = await v2.db.from("integrations").select("status, mode");
    expect(integrations?.every((i) => i.mode === "demo" && i.status === "demo")).toBe(true);
  });

  it("anonymous users cannot create real workspaces", async () => {
    const visitor = await createAnonymousUser();
    const { error } = await visitor.db.rpc("create_workspace", { p_name: "Sneaky" });
    expect(error?.code).toBe("42501");
  });
});
