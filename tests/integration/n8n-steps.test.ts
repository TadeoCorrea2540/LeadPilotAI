import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { signedHeaders, workspaceWebhookKey } from "@/lib/security/signature";
import { runStepFromN8n, startStepRunFromN8n } from "@/services/ingestion/n8n-steps";
import { ingestWebhookLead } from "@/services/ingestion/webhook-leads";
import { admin, cleanup, createUser, createWorkspaceFor, type TestUser } from "./helpers";

/**
 * D115: n8n runs workflow B one step per call. The app checks the order,
 * holds the job for one n8n execution at a time, answers a repeated step
 * without running it again, and settles the job like its own worker would.
 */

afterAll(cleanup);

const MASTER = "m".repeat(64);
const N8N_SECRET = "n".repeat(64);
const STEPS = [
  "load_lead",
  "company_research",
  "ai_qualification",
  "compute_score",
  "save_assessment",
] as const;

let owner: TestUser;
let ws: string;

beforeAll(async () => {
  owner = await createUser("steps-owner");
  ws = await createWorkspaceFor(owner, "Step runs");
});

const uniq = () => randomUUID().slice(0, 8);

/** A new lead from the webhook, with its qualification job still queued. */
async function queuedJob(): Promise<{ jobId: string; leadId: string }> {
  const rawBody = JSON.stringify({
    full_name: "Grace Hopper",
    email: `grace-${uniq()}@navy.example`,
    company_name: "Harbor Analytics",
    message: "We want a demo next week.",
  });
  const headers = new Headers(
    signedHeaders(workspaceWebhookKey(MASTER, ws), rawBody, `delivery-${uniq()}`),
  );
  const res = await ingestWebhookLead(admin, {
    workspaceId: ws,
    rawBody,
    headers,
    masterSecret: MASTER,
  });
  expect(res.status).toBe(201);
  return { jobId: res.jobId!, leadId: String(res.body.lead_id) };
}

function start(jobId: string, execution: string, secret = N8N_SECRET) {
  const rawBody = JSON.stringify({ job_id: jobId, n8n_execution_id: execution });
  return startStepRunFromN8n(admin, {
    rawBody,
    headers: new Headers(signedHeaders(secret, rawBody, `n8n:${execution}:${jobId}:start`)),
    secret: N8N_SECRET,
  });
}

function step(token: string, body: Record<string, unknown>) {
  return runStepFromN8n(admin, {
    rawBody: JSON.stringify(body),
    headers: new Headers({ authorization: `Bearer ${token}` }),
  });
}

async function open(jobId: string, execution = uniq()) {
  const res = await start(jobId, execution);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return String(res.body.run_token);
}

const jobOf = async (jobId: string) =>
  (await admin.from("automation_jobs").select("*").eq("id", jobId).single()).data!;

async function runOf(jobId: string) {
  const { data } = await admin
    .from("workflow_executions")
    .select(
      "id, driver, n8n_execution_id, status, error, execution_events(step_key, status, sequence)",
    )
    .eq("job_id", jobId)
    .order("started_at", { ascending: false });
  return data!;
}

describe("starting a run", () => {
  it("needs n8n's signature and a queued qualification job", async () => {
    const { jobId } = await queuedJob();
    expect((await start(jobId, "1", "w".repeat(64))).status).toBe(401);
    expect((await jobOf(jobId)).status).toBe("queued");
    expect((await start(randomUUID(), "1")).status).toBe(404);

    const { data: other } = await admin
      .from("automation_jobs")
      .insert({
        workspace_id: ws,
        type: "crm.sync",
        payload: {},
        idempotency_key: `test:${uniq()}`,
      })
      .select("id")
      .single();
    expect((await start(other!.id, "1")).body).toMatchObject({ error: "not_stepwise" });
  });

  it("holds the job for one n8n execution; the same execution can ask again", async () => {
    const { jobId } = await queuedJob();
    const first = await start(jobId, "500");
    expect(first.status).toBe(200);
    expect((await jobOf(jobId)).locked_by).toBe("n8n:500");
    expect((await start(jobId, "501")).body).toMatchObject({ error: "not_queued" });

    // A lost answer: the same execution gets a new token, and the old one stops working.
    const again = await start(jobId, "500");
    expect(again.body).toMatchObject({ resumed: true });
    expect(again.body.run_token).not.toBe(first.body.run_token);
    expect((await step(String(first.body.run_token), { step: "load_lead" })).status).toBe(401);
    expect((await step(String(again.body.run_token), { step: "load_lead" })).status).toBe(200);
    expect(await runOf(jobId)).toHaveLength(1);
  });
});

describe("running the steps", () => {
  it("runs them one per call and records one n8n run, like the worker would", async () => {
    const { jobId, leadId } = await queuedJob();
    const token = await open(jobId, "700");
    const answers = [];
    for (const name of STEPS) {
      const res = await step(token, { step: name });
      expect(res.status, `${name}: ${JSON.stringify(res.body)}`).toBe(200);
      answers.push(res.body);
    }
    expect(answers[0]).toMatchObject({ step: "load_lead", company: true });
    expect(answers[2]).toMatchObject({ step: "ai_qualification", simulated: true });
    const saved = answers[4]!;
    expect(saved).toMatchObject({ step: "save_assessment", crm_sync_queued: expect.any(Boolean) });
    expect(typeof saved.total).toBe("number");
    // n8n sees the score, never the lead's details.
    expect(JSON.stringify(answers)).not.toMatch(/grace|navy|demo next week/i);

    const job = await jobOf(jobId);
    expect(["succeeded", "needs_review"]).toContain(job.status);
    expect(job.locked_by).toBeNull();
    const [run] = await runOf(jobId);
    expect(run).toMatchObject({ driver: "n8n", n8n_execution_id: "700" });
    expect(run!.status).toBe(saved.needs_review ? "needs_review" : "succeeded");
    expect(
      [...run!.execution_events].sort((a, b) => a.sequence - b.sequence).map((e) => e.step_key),
    ).toEqual([...STEPS]);

    const { data: lead } = await admin.from("leads").select("ai_score").eq("id", leadId).single();
    expect(lead!.ai_score).toBe(saved.total);
    // The run is over: its state is gone and its token no longer works.
    const { count } = await admin
      .from("n8n_step_runs")
      .select("execution_id", { count: "exact", head: true })
      .eq("job_id", jobId);
    expect(count).toBe(0);
    expect((await step(token, { step: "save_assessment" })).body).toMatchObject({
      error: "unknown_run",
    });
  });

  it("answers a repeated step with its first answer and calls the AI once", async () => {
    const { jobId, leadId } = await queuedJob();
    const token = await open(jobId);
    await step(token, { step: "load_lead" });
    const first = await step(token, { step: "ai_qualification" });
    const again = await step(token, { step: "ai_qualification" });
    expect(again.body).toEqual({ ...first.body, replayed: true });
    const { count } = await admin
      .from("ai_usage_events")
      .select("id", { count: "exact", head: true })
      .eq("lead_id", leadId)
      .eq("request_type", "qualification");
    expect(count).toBe(1);
  });

  it("refuses steps whose inputs don't exist yet, then goes on", async () => {
    const { jobId } = await queuedJob();
    const token = await open(jobId);
    expect((await step(token, { step: "compute_score" })).body).toMatchObject({
      error: "out_of_order",
      needs: "ai_qualification",
    });
    expect((await step(token, { step: "ai_qualification" })).body).toMatchObject({
      needs: "load_lead",
    });
    await step(token, { step: "load_lead" });
    await step(token, { step: "ai_qualification" });
    expect((await step(token, { step: "company_research" })).status).toBe(409);
    // Research is optional: scoring goes on without it.
    expect((await step(token, { step: "compute_score" })).status).toBe(200);
    expect((await jobOf(jobId)).status).toBe("running");
  });

  it("stops when the run no longer holds the job", async () => {
    const { jobId } = await queuedJob();
    const token = await open(jobId);
    // What the stale-lock sweep does when n8n goes quiet for too long.
    await admin
      .from("automation_jobs")
      .update({ status: "queued", locked_by: null, locked_at: null })
      .eq("id", jobId);
    expect((await step(token, { step: "load_lead" })).body).toMatchObject({ error: "lease_lost" });

    // A later n8n execution takes over and closes what the first one left.
    await open(jobId, "800");
    const runs = await runOf(jobId);
    expect(runs.map((r) => r.status).sort()).toEqual(["failed", "running"]);
    expect((await step(token, { step: "load_lead" })).status).toBe(401);
  });

  it("settles the job when a step fails, like the worker", async () => {
    const { jobId, leadId } = await queuedJob();
    const token = await open(jobId);
    await admin.from("leads").update({ archived_at: new Date().toISOString() }).eq("id", leadId);
    const res = await step(token, { step: "load_lead" });
    expect(res).toMatchObject({
      status: 422,
      body: { error: "step_failed", step: "load_lead", job_status: "failed" },
    });
    const [run] = await runOf(jobId);
    expect(run).toMatchObject({ status: "failed", error: "The lead was archived or deleted." });
    expect(run!.execution_events).toEqual([
      expect.objectContaining({ step_key: "load_lead", status: "failed" }),
    ]);
  });

  it("ends the run when n8n reports that it gave up", async () => {
    const { jobId } = await queuedJob();
    const token = await open(jobId);
    await step(token, { step: "load_lead" });
    const report = await step(token, { step: "report_failure", failed_node: "AI qualification" });
    expect(report.body).toMatchObject({ status: "reported" });
    const job = await jobOf(jobId);
    expect(job.status).not.toBe("running");
    expect(job.last_error).toContain('n8n stopped at "AI qualification"');
    const [run] = await runOf(jobId);
    expect(run!.status).toBe("failed");
    // Reporting again (or after the app ended the run itself) changes nothing.
    expect((await step(token, { step: "report_failure" })).body).toEqual({
      status: "nothing_to_do",
    });
  });

  it("rejects malformed tokens and bodies", async () => {
    const bad = await runStepFromN8n(admin, {
      rawBody: JSON.stringify({ step: "load_lead" }),
      headers: new Headers({ authorization: "Bearer short" }),
    });
    expect(bad.status).toBe(401);
    const token = "a".repeat(43);
    expect((await step(token, { step: "drop_tables" })).status).toBe(422);
    expect((await step(token, { step: "report_failure", failed_node: "<script>" })).status).toBe(
      422,
    );
    expect((await step(token, { step: "load_lead" })).status).toBe(401);
  });
});
