import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AiError } from "@/lib/ai/errors";
import { fixtureProvider } from "@/lib/ai/fixture";
import type { AiProvider } from "@/lib/ai/types";
import { runJob } from "@/services/jobs/worker";
import {
  addMember,
  admin,
  cleanup,
  createAnonymousUser,
  createUser,
  createWorkspaceFor,
  type TestUser,
} from "./helpers";

afterAll(cleanup);

let owner: TestUser;
let operator: TestUser;
let viewer: TestUser;
let ws: string;

beforeAll(async () => {
  owner = await createUser("q-owner");
  operator = await createUser("q-operator");
  viewer = await createUser("q-viewer");
  ws = await createWorkspaceFor(owner, "Qualification");
  await addMember(ws, operator, "sales_operator");
  await addMember(ws, viewer, "viewer");
  await admin
    .from("workspace_settings")
    .update({
      icp: { industries: ["Logistics"], company_sizes: ["51-200"], regions: [], notes: "" },
    })
    .eq("workspace_id", ws);
});

async function newLead(user: TestUser = operator, extra: Record<string, unknown> = {}) {
  const { data: company } = await admin
    .from("companies")
    .insert({
      workspace_id: ws,
      name: "Northwind",
      domain: `nw-${randomUUID().slice(0, 8)}.example`,
      industry: "Logistics",
      size_band: "51-200",
    })
    .select("id")
    .single();
  const { data, error } = await user.db
    .from("leads")
    .insert({
      workspace_id: ws,
      company_id: company!.id,
      full_name: "Dana Reyes",
      email: `dana-${randomUUID().slice(0, 8)}@example.com`,
      job_title: "VP Sales",
      source: "manual",
      message: "We miss follow-ups in a spreadsheet. Can we see a demo and pricing this quarter?",
      budget_text: "$1,500/month",
      urgency: "high",
      created_by: user.id,
      ...extra,
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

async function enqueue(leadId: string, user: TestUser = operator) {
  const { data, error } = await user.db
    .from("automation_jobs")
    .insert({
      workspace_id: ws,
      type: "lead.qualify",
      payload: { leadId },
      idempotency_key: `lead.qualify:${leadId}:${randomUUID()}`,
      lead_id: leadId,
      max_attempts: 5,
      created_by: user.id,
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

const failing = (error: AiError): AiProvider => ({
  name: "anthropic",
  simulated: false,
  generateStructured: () => Promise.reject(error),
});

describe("scoring columns are server-managed", () => {
  it("operators cannot write scores, stages or assessments directly", async () => {
    const leadId = await newLead();
    for (const patch of [
      { ai_score: 99 },
      { qualification: "hot" },
      { score_overridden: true },
      { pipeline_stage: "won" },
      { crm_sync_status: "synced" },
    ]) {
      const { error } = await operator.db.from("leads").update(patch).eq("id", leadId);
      expect(error?.code, JSON.stringify(patch)).toBe("42501");
    }
    const insertAssessment = await operator.db.from("lead_assessments").insert({
      workspace_id: ws,
      lead_id: leadId,
      total_score: 99,
      label: "hot",
      category_scores: {},
      prompt_version: "x",
      model: "x",
      provider: "fixture",
      created_by: operator.id,
    });
    expect(insertAssessment.error?.code).toBe("42501");
    const insertEvent = await operator.db.from("pipeline_events").insert({
      workspace_id: ws,
      lead_id: leadId,
      to_stage: "won",
      actor_id: operator.id,
    });
    expect(insertEvent.error?.code).toBe("42501");

    // Contact fields stay editable.
    const edit = await operator.db.from("leads").update({ job_title: "CRO" }).eq("id", leadId);
    expect(edit.error).toBeNull();
  });

  it("record_assessment and move_lead_stage still work through their checks", async () => {
    const leadId = await newLead();
    const cats = {
      profile_fit: { score: 20, max: 30, evidence: [] },
      purchase_intent: { score: 20, max: 25, evidence: [] },
      business_need: { score: 10, max: 20, evidence: [] },
      budget_alignment: { score: 10, max: 15, evidence: [] },
      authority: { score: 5, max: 10, evidence: [] },
    };
    const args = {
      p_lead_id: leadId,
      p_category_scores: cats,
      p_total_score: 65,
      p_needs_review: false,
      p_confidence: "medium",
      p_summary: "s",
      p_strengths: [],
      p_risks: [],
      p_missing_info: [],
      p_next_action: "n",
      p_prompt_version: "qualify/v1",
      p_model: "fixture:qualification",
      p_provider: "fixture",
      p_is_simulated: true,
    };
    expect((await viewer.db.rpc("record_assessment", args)).error?.code).toBe("42501");
    expect(
      (await operator.db.rpc("record_assessment", { ...args, p_total_score: 90 })).error?.code,
    ).toBe("22023");
    const ok = await operator.db.rpc("record_assessment", args);
    expect(ok.error).toBeNull();
    expect(ok.data?.created_by).toBe(operator.id);

    const { data: lead } = await admin
      .from("leads")
      .select("ai_score, qualification")
      .eq("id", leadId)
      .single();
    expect(lead).toEqual({ ai_score: 65, qualification: "warm" });

    expect(
      (await viewer.db.rpc("move_lead_stage", { p_lead_id: leadId, p_to_stage: "qualified" })).error
        ?.code,
    ).toBe("42501");
    expect(
      (await operator.db.rpc("move_lead_stage", { p_lead_id: leadId, p_to_stage: "qualified" }))
        .error,
    ).toBeNull();
  });

  it("the job helper functions are not callable by users", async () => {
    const leadId = await newLead();
    for (const [fn, args] of [
      ["flag_lead_for_review", { p_lead_id: leadId }],
      ["claim_job", { p_job_id: randomUUID(), p_worker: "x" }],
      ["release_stale_jobs", { p_older_than_seconds: 1 }],
    ] as const) {
      const { error } = await owner.db.rpc(fn, args as never);
      expect(error?.code, fn).toBe("42501");
    }
  });
});

describe("qualification job", () => {
  it("scores a lead with the simulated provider and records usage and execution", async () => {
    const leadId = await newLead();
    const jobId = await enqueue(leadId);
    expect(await runJob(jobId, { aiProvider: fixtureProvider })).toBe("succeeded");

    const { data: job } = await admin.from("automation_jobs").select("*").eq("id", jobId).single();
    expect(job).toMatchObject({ status: "succeeded", attempts: 1, locked_at: null });

    const { data: assessment } = await admin
      .from("lead_assessments")
      .select("*")
      .eq("lead_id", leadId)
      .single();
    expect(assessment).toMatchObject({
      kind: "ai",
      prompt_version: "qualify/v2",
      provider: "fixture",
      is_simulated: true,
      created_by: operator.id,
    });
    const cats = assessment!.category_scores as Record<
      string,
      { score: number; max: number; evidence: string[] }
    >;
    expect(Object.keys(cats).sort()).toEqual([
      "authority",
      "budget_alignment",
      "business_need",
      "profile_fit",
      "purchase_intent",
    ]);
    const sum = Object.values(cats).reduce((s, c) => s + c.score, 0);
    expect(assessment!.total_score).toBe(sum);
    expect(cats.profile_fit!.evidence.some((e) => e.includes("Logistics"))).toBe(true);

    const { data: lead } = await admin
      .from("leads")
      .select("ai_score, qualification")
      .eq("id", leadId)
      .single();
    expect(lead!.ai_score).toBe(sum);

    const { data: usage } = await admin
      .from("ai_usage_events")
      .select("*")
      .eq("lead_id", leadId)
      .order("created_at");
    // Company research (M11) runs first for a company with a domain, then qualification.
    expect(usage!.map((u) => u.request_type)).toEqual(["research", "qualification"]);
    expect(usage![1]).toMatchObject({
      success: true,
      is_simulated: true,
      provider: "fixture",
      request_type: "qualification",
      created_by: operator.id,
    });
    expect(Number(usage![0]!.estimated_cost_usd)).toBe(0);

    const { data: exec } = await admin
      .from("workflow_executions")
      .select("status, is_simulated, driver, execution_events(step_key, status, sequence)")
      .eq("job_id", jobId)
      .single();
    expect(exec!.driver).toBe("inline");
    expect(exec!.is_simulated).toBe(true);
    expect(["succeeded", "needs_review"]).toContain(exec!.status);
    const steps = [...exec!.execution_events]
      .sort((a, b) => a.sequence - b.sequence)
      .map((e) => e.step_key);
    expect(steps).toEqual([
      "load_lead",
      "company_research",
      "ai_qualification",
      "compute_score",
      "save_assessment",
    ]);
  });

  it("a job runs once: a second claim finds nothing", async () => {
    const jobId = await enqueue(await newLead());
    expect(await runJob(jobId, { aiProvider: fixtureProvider })).toBe("succeeded");
    expect(await runJob(jobId, { aiProvider: fixtureProvider })).toBeNull();
  });

  it("invalid AI output fails the job cleanly and flags the lead for review", async () => {
    const leadId = await newLead();
    const jobId = await enqueue(leadId);
    const provider = failing(
      new AiError("invalid_output", "The model's answer did not match the expected format.", {
        provider: "anthropic",
        model: "claude-haiku-5-5",
        latencyMs: 900,
        usage: { inputTokens: 1200, outputTokens: 300, cacheReadTokens: 0, cacheWriteTokens: 0 },
      }),
    );
    expect(await runJob(jobId, { aiProvider: provider })).toBe("failed");

    const { data: job } = await admin
      .from("automation_jobs")
      .select("status, last_error")
      .eq("id", jobId)
      .single();
    expect(job!.status).toBe("failed");
    expect(job!.last_error).toMatch(/expected format/);

    const { data: lead } = await admin
      .from("leads")
      .select("qualification, ai_score")
      .eq("id", leadId)
      .single();
    expect(lead).toEqual({ qualification: "needs_review", ai_score: null });
    expect(
      (await admin.from("lead_assessments").select("id").eq("lead_id", leadId)).data,
    ).toHaveLength(0);

    const { data: usage } = await admin
      .from("ai_usage_events")
      .select("*")
      .eq("lead_id", leadId)
      .eq("request_type", "qualification")
      .single();
    expect(usage).toMatchObject({
      success: false,
      error_code: "invalid_output",
      output_tokens: 300,
    });
    expect(Number(usage!.estimated_cost_usd)).toBeGreaterThan(0);

    const { data: exec } = await admin
      .from("workflow_executions")
      .select("status, error")
      .eq("job_id", jobId)
      .single();
    expect(exec!.status).toBe("failed");

    const { data: notes } = await admin
      .from("notifications")
      .select("title, link")
      .eq("user_id", operator.id)
      .eq("link", `/app/leads/${leadId}`);
    expect(notes).toHaveLength(1);
  });

  it("transient errors are retried later with backoff, not marked failed", async () => {
    const leadId = await newLead();
    const jobId = await enqueue(leadId);
    const provider = failing(
      new AiError("rate_limited", "The AI provider request failed.", {
        provider: "anthropic",
        model: "claude-haiku-5-5",
        latencyMs: 100,
      }),
    );
    const before = Date.now();
    expect(await runJob(jobId, { aiProvider: provider })).toBe("queued");
    const { data: job } = await admin.from("automation_jobs").select("*").eq("id", jobId).single();
    expect(job).toMatchObject({ status: "queued", attempts: 1, locked_at: null });
    // First retry: 30–60 s (jittered), ±1 s for rounding and the run itself.
    const delay = new Date(job!.next_run_at).getTime() - before;
    expect(delay).toBeGreaterThan(29_000);
    expect(delay).toBeLessThan(65_000);
    const { data: lead } = await admin
      .from("leads")
      .select("qualification")
      .eq("id", leadId)
      .single();
    expect(lead!.qualification).toBe("unscored");
  });

  it("an exhausted retry budget marks the job dead and flags the lead", async () => {
    const leadId = await newLead();
    const jobId = await enqueue(leadId);
    await admin.from("automation_jobs").update({ attempts: 4 }).eq("id", jobId);
    const provider = failing(
      new AiError("overloaded", "The AI provider request failed.", {
        provider: "anthropic",
        model: "claude-haiku-5-5",
        latencyMs: 100,
      }),
    );
    expect(await runJob(jobId, { aiProvider: provider })).toBe("dead");
    const { data: lead } = await admin
      .from("leads")
      .select("qualification")
      .eq("id", leadId)
      .single();
    expect(lead!.qualification).toBe("needs_review");
  });

  it("archived leads fail permanently without being flagged", async () => {
    const leadId = await newLead();
    const jobId = await enqueue(leadId);
    await operator.db
      .from("leads")
      .update({ archived_at: new Date().toISOString() })
      .eq("id", leadId);
    expect(await runJob(jobId, { aiProvider: fixtureProvider })).toBe("failed");
    const { data: lead } = await admin
      .from("leads")
      .select("qualification")
      .eq("id", leadId)
      .single();
    expect(lead!.qualification).toBe("unscored");
  });

  it("viewers cannot enqueue jobs", async () => {
    const leadId = await newLead();
    await expect(enqueue(leadId, viewer)).rejects.toMatchObject({ code: "42501" });
  });
});

describe("demo workspace qualification", () => {
  it("qualifies a cloned demo lead (md5-derived ids) with the simulated provider", async () => {
    const visitor = await createAnonymousUser();
    const { data: demoWs } = await visitor.db.rpc("clone_demo_workspace", { p_ttl_hours: 1 });
    const { data: lead } = await admin
      .from("leads")
      .select("id")
      .eq("workspace_id", demoWs!)
      .eq("qualification", "unscored")
      .limit(1)
      .single();
    const { data: job, error } = await visitor.db
      .from("automation_jobs")
      .insert({
        workspace_id: demoWs!,
        type: "lead.qualify",
        payload: { leadId: lead!.id },
        idempotency_key: `demo-${randomUUID()}`,
        lead_id: lead!.id,
        created_by: visitor.id,
      })
      .select("id")
      .single();
    expect(error).toBeNull();
    // No injected provider: the registry must pick the simulated one for demos.
    expect(await runJob(job!.id)).toBe("succeeded");
    const { data: assessment } = await admin
      .from("lead_assessments")
      .select("is_simulated, provider")
      .eq("lead_id", lead!.id)
      .single();
    expect(assessment).toEqual({ is_simulated: true, provider: "fixture" });
  });
});

describe("demo quotas", () => {
  it("caps leads per demo workspace, including bulk inserts", async () => {
    const visitor = await createAnonymousUser();
    const { data: demoWs } = await visitor.db.rpc("clone_demo_workspace", { p_ttl_hours: 1 });
    const { count } = await admin
      .from("leads")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", demoWs!);
    const room = 200 - (count ?? 0);
    const rows = (n: number) =>
      Array.from({ length: n }, () => ({
        workspace_id: demoWs!,
        full_name: "Bulk",
        email: `bulk-${randomUUID().slice(0, 12)}@example.com`,
        source: "manual",
      }));
    expect((await visitor.db.from("leads").insert(rows(room + 1))).error?.code).toBe("54000");
    expect((await visitor.db.from("leads").insert(rows(room))).error).toBeNull();
    expect((await visitor.db.from("leads").insert(rows(1))).error?.code).toBe("54000");
  });

  it("caps AI runs per hour per demo workspace", async () => {
    const visitor = await createAnonymousUser();
    const { data: demoWs } = await visitor.db.rpc("clone_demo_workspace", { p_ttl_hours: 1 });
    const { data: lead } = await admin
      .from("leads")
      .select("id")
      .eq("workspace_id", demoWs!)
      .limit(1)
      .single();
    let refusedAt = -1;
    for (let i = 0; i < 32 && refusedAt < 0; i++) {
      const { error } = await visitor.db.from("automation_jobs").insert({
        workspace_id: demoWs!,
        type: "lead.qualify",
        payload: { leadId: lead!.id },
        idempotency_key: `quota-${randomUUID()}`,
        lead_id: lead!.id,
        created_by: visitor.id,
      });
      if (error) {
        expect(error.code).toBe("54000");
        refusedAt = i;
      }
    }
    expect(refusedAt).toBe(30);
  });
});
