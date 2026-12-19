import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { signedHeaders, workspaceWebhookKey } from "@/lib/security/signature";
import { runJobFromN8n } from "@/services/ingestion/n8n-callback";
import { ingestWebhookLead } from "@/services/ingestion/webhook-leads";
import { admin, cleanup, createUser, createWorkspaceFor, type TestUser } from "./helpers";

/**
 * M13 acceptance: a repeated webhook delivery creates one lead; a bad
 * signature gets 401; n8n callbacks run a job once.
 */

afterAll(cleanup);

const MASTER = "m".repeat(64);
const N8N_SECRET = "n".repeat(64);
const TEMPLATE_ID = "00000000-0000-4000-8000-00000000d3e0";

let owner: TestUser;
let ws: string, wsB: string;

beforeAll(async () => {
  owner = await createUser("webhook-owner");
  ws = await createWorkspaceFor(owner, "Webhook test");
  wsB = await createWorkspaceFor(owner, "Webhook other");
});

const uniq = () => randomUUID().slice(0, 8);

function deliver(
  workspaceId: string,
  payload: Record<string, unknown> | string,
  opts: { key?: string; idempotencyKey?: string; signFor?: string; at?: number } = {},
) {
  const rawBody = typeof payload === "string" ? payload : JSON.stringify(payload);
  const key = opts.key ?? workspaceWebhookKey(MASTER, opts.signFor ?? workspaceId);
  const headers = new Headers(
    signedHeaders(key, rawBody, opts.idempotencyKey ?? `delivery-${uniq()}`, opts.at),
  );
  return ingestWebhookLead(admin, { workspaceId, rawBody, headers, masterSecret: MASTER });
}

async function leadsWithEmail(workspaceId: string, email: string) {
  const { data, error } = await admin
    .from("leads")
    .select("id, source, external_source_id, company_id, created_by, owner_id")
    .eq("workspace_id", workspaceId)
    .eq("email_normalized", email);
  if (error) throw error;
  return data;
}

async function ingestionRuns(workspaceId: string) {
  const { data, error } = await admin
    .from("workflow_executions")
    .select(
      "id, status, trigger, driver, lead_id, error, execution_events(step_key, status, sequence)",
    )
    .eq("workspace_id", workspaceId)
    .eq("workflow_key", "lead_ingestion")
    .order("started_at");
  if (error) throw error;
  return data;
}

describe("signed lead webhook (workflow A)", () => {
  it("creates the lead, its company and a qualification job, and records the run", async () => {
    const email = `ada-${uniq()}@engines.example`;
    const before = (await ingestionRuns(ws)).length;
    const res = await deliver(ws, {
      external_id: `form-${uniq()}`,
      source: "form",
      full_name: "Ada Lovelace",
      email,
      company_name: "Analytical Engines",
      message: "We need help with lead routing.",
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: "created", qualification: "queued" });
    expect(res.jobId).toBe(res.body.qualification_job_id);

    const [lead] = await leadsWithEmail(ws, email);
    expect(lead).toMatchObject({ id: res.body.lead_id, source: "form", created_by: null });
    const { data: company } = await admin
      .from("companies")
      .select("domain, name")
      .eq("id", lead!.company_id!)
      .single();
    expect(company).toEqual({ domain: "engines.example", name: "Analytical Engines" });

    const { data: job } = await admin
      .from("automation_jobs")
      .select("type, status, payload, created_by, lead_id")
      .eq("id", res.jobId!)
      .single();
    expect(job).toMatchObject({
      type: "lead.qualify",
      status: "queued",
      created_by: null,
      lead_id: lead!.id,
      payload: { leadId: lead!.id, trigger: "webhook" },
    });

    const { data: audit } = await admin
      .from("audit_logs")
      .select("actor_type, actor_id, after")
      .eq("workspace_id", ws)
      .eq("entity_id", lead!.id)
      .eq("action", "lead.create")
      .single();
    expect(audit).toMatchObject({ actor_type: "webhook", actor_id: null });
    expect(JSON.stringify(audit!.after)).not.toContain("Ada");

    const runs = await ingestionRuns(ws);
    expect(runs).toHaveLength(before + 1);
    const run = runs.at(-1)!;
    expect(run).toMatchObject({
      status: "succeeded",
      trigger: "webhook",
      driver: "inline",
      lead_id: lead!.id,
    });
    expect(
      [...run.execution_events].sort((a, b) => a.sequence - b.sequence).map((e) => e.step_key),
    ).toEqual(["receive", "validate_payload", "deduplicate", "create_lead"]);
  });

  it("answers a repeated delivery from the receipt: one lead, one run", async () => {
    const email = `grace-${uniq()}@navy.example`;
    const payload = { full_name: "Grace Hopper", email };
    const key = `delivery-${uniq()}`;
    const first = await deliver(ws, payload, { idempotencyKey: key });
    const runsAfterFirst = (await ingestionRuns(ws)).length;
    const again = await deliver(ws, payload, { idempotencyKey: key });

    expect(first.status).toBe(201);
    expect(again).toMatchObject({ status: 201, replayed: true, body: first.body });
    expect(again.jobId).toBeUndefined();
    expect(await leadsWithEmail(ws, email)).toHaveLength(1);
    expect(await ingestionRuns(ws)).toHaveLength(runsAfterFirst);

    const reused = await deliver(
      ws,
      { ...payload, full_name: "Someone Else" },
      { idempotencyKey: key },
    );
    expect(reused).toMatchObject({ status: 422, body: { error: "idempotency_key_reused" } });
  });

  it("matches an existing lead by email or external id instead of creating another", async () => {
    const email = `alan-${uniq()}@bletchley.example`;
    const external = `crm-${uniq()}`;
    const created = await deliver(ws, { full_name: "Alan Turing", email, external_id: external });
    const byEmail = await deliver(ws, { full_name: "A. Turing", email: email.toUpperCase() });
    const byExternal = await deliver(ws, {
      full_name: "Alan Turing",
      email: `other-${uniq()}@bletchley.example`,
      external_id: external,
    });
    expect(byEmail).toMatchObject({
      status: 200,
      body: { status: "duplicate", matched_by: "email", lead_id: created.body.lead_id },
    });
    expect(byExternal).toMatchObject({
      status: 200,
      body: { status: "duplicate", matched_by: "external_id", lead_id: created.body.lead_id },
    });
    expect(byEmail.jobId).toBeUndefined();
    expect(await leadsWithEmail(ws, email)).toHaveLength(1);
  });

  it("creates one lead when the same lead arrives twice at once", async () => {
    const email = `katherine-${uniq()}@nasa.example`;
    const payload = { full_name: "Katherine Johnson", email };
    const key = `delivery-${uniq()}`;
    const sameKey = await Promise.all([
      deliver(ws, payload, { idempotencyKey: key }),
      deliver(ws, payload, { idempotencyKey: key }),
    ]);
    expect(sameKey.map((r) => r.status).sort()).toEqual(
      sameKey.some((r) => r.status === 409) ? [201, 409] : [201, 201],
    );
    const email2 = `dorothy-${uniq()}@nasa.example`;
    const differentKeys = await Promise.all([
      deliver(ws, { full_name: "Dorothy Vaughan", email: email2 }),
      deliver(ws, { full_name: "Dorothy Vaughan", email: email2 }),
    ]);
    expect(differentKeys.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(await leadsWithEmail(ws, email)).toHaveLength(1);
    expect(await leadsWithEmail(ws, email2)).toHaveLength(1);
  });

  it("rejects bad signatures with 401 and records nothing", async () => {
    const email = `mallory-${uniq()}@evil.example`;
    const runsBefore = (await ingestionRuns(ws)).length;
    const payload = { full_name: "Mallory", email };
    const results = await Promise.all([
      deliver(ws, payload, { key: "w".repeat(64) }),
      deliver(ws, payload, { signFor: wsB }), // another workspace's key
      deliver(ws, payload, { at: Date.now() - 10 * 60_000 }), // replayed later
      ingestWebhookLead(admin, {
        workspaceId: ws,
        rawBody: JSON.stringify(payload),
        headers: new Headers(),
        masterSecret: MASTER,
      }),
    ]);
    for (const r of results)
      expect(r).toMatchObject({ status: 401, body: { error: "unauthorized" } });
    expect(await leadsWithEmail(ws, email)).toHaveLength(0);
    expect(await ingestionRuns(ws)).toHaveLength(runsBefore);
  });

  it("refuses the demo template and unknown workspaces", async () => {
    const payload = { full_name: "Nobody", email: `n-${uniq()}@x.example` };
    expect((await deliver(TEMPLATE_ID, payload)).status).toBe(404);
    expect((await deliver(randomUUID(), payload)).status).toBe(404);
    expect((await deliver("not-a-uuid", payload)).status).toBe(404);
  });

  it("records an invalid payload as a failed run and frees the key for a corrected resend", async () => {
    const key = `delivery-${uniq()}`;
    const bad = await deliver(ws, { full_name: "", email: "nope" }, { idempotencyKey: key });
    expect(bad.status).toBe(422);
    expect(bad.body).toMatchObject({ error: "invalid_payload" });
    const fields = (bad.body.issues as { path: string }[]).map((i) => i.path).sort();
    expect(fields).toEqual(["email", "full_name"]);
    const failed = (await ingestionRuns(ws)).at(-1)!;
    expect(failed.status).toBe("failed");
    expect(failed.error).toContain("email");
    expect(failed.execution_events.find((e) => e.step_key === "validate_payload")?.status).toBe(
      "failed",
    );

    expect((await deliver(ws, "{not json", { idempotencyKey: `delivery-${uniq()}` })).status).toBe(
      422,
    );

    const email = `fixed-${uniq()}@x.example`;
    const fixed = await deliver(ws, { full_name: "Fixed", email }, { idempotencyKey: key });
    expect(fixed.status).toBe(201);
  });
});

describe("n8n job callback", () => {
  let jobId: string;

  beforeAll(async () => {
    const res = await deliver(ws, {
      full_name: "Mary Jackson",
      email: `mary-${uniq()}@nasa.example`,
    });
    jobId = res.jobId!;
  });

  const callback = (
    body: Record<string, unknown>,
    key = `n8n:${uniq()}:${body.job_id}`,
    secret = N8N_SECRET,
  ) => {
    const rawBody = JSON.stringify(body);
    return runJobFromN8n(admin, {
      rawBody,
      headers: new Headers(signedHeaders(secret, rawBody, key)),
      secret: N8N_SECRET,
    });
  };

  it("rejects unsigned or wrongly signed calls", async () => {
    const res = await callback({ job_id: jobId }, undefined, "w".repeat(64));
    expect(res).toMatchObject({ status: 401 });
    const { data } = await admin.from("automation_jobs").select("status").eq("id", jobId).single();
    expect(data!.status).toBe("queued");
  });

  it("runs the job once, recorded as sequenced by n8n, and replays the answer", async () => {
    const key = `n8n:1234:${jobId}`;
    const first = await callback({ job_id: jobId, n8n_execution_id: "1234" }, key);
    expect(first.status).toBe(200);
    expect(["succeeded", "needs_review"]).toContain(first.body.status);

    const { data: runs } = await admin
      .from("workflow_executions")
      .select("workflow_key, driver, n8n_execution_id, status")
      .eq("job_id", jobId);
    expect(runs).toEqual([
      expect.objectContaining({
        workflow_key: "research_qualification",
        driver: "n8n",
        n8n_execution_id: "1234",
      }),
    ]);

    const again = await callback({ job_id: jobId, n8n_execution_id: "1234" }, key);
    expect(again).toMatchObject({ status: 200, replayed: true, body: first.body });
    const other = await callback({ job_id: jobId, n8n_execution_id: "1235" });
    expect(other.body).toMatchObject({ status: "skipped" });

    const { count } = await admin
      .from("workflow_executions")
      .select("id", { count: "exact", head: true })
      .eq("job_id", jobId);
    expect(count).toBe(1);
  });

  it("answers unknown jobs and bad bodies without running anything", async () => {
    expect((await callback({ job_id: randomUUID() })).status).toBe(404);
    expect((await callback({ job_id: "nope" })).status).toBe(422);
    expect((await callback({ job_id: jobId, extra: "x".repeat(100) }, "short")).status).toBe(400);
  });
});
