import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CrmError, type CrmAdapter } from "@/lib/integrations/hubspot/types";
import { runJob } from "@/services/jobs/worker";
import {
  addMember,
  admin,
  cleanup,
  createUser,
  createWorkspaceFor,
  type TestUser,
} from "./helpers";

/**
 * M18: safe manual retry, dismissal, workflow G's recovery pass, pruning and
 * rate limits. Sends and bookings are never repeated by anyone but a person
 * resolving them where they happened.
 */

afterAll(cleanup);

let owner: TestUser, operator: TestUser, viewer: TestUser, stranger: TestUser;
let ws: string;

beforeAll(async () => {
  owner = await createUser("rec-owner");
  operator = await createUser("rec-operator");
  viewer = await createUser("rec-viewer");
  stranger = await createUser("rec-stranger");
  ws = await createWorkspaceFor(owner, "Recovery");
  await createWorkspaceFor(stranger, "Recovery other");
  await addMember(ws, operator, "sales_operator");
  await addMember(ws, viewer, "viewer");
});

const uniq = () => randomUUID().slice(0, 8);

/** A job in a given end state, as the worker would leave it. */
async function job(
  type: string,
  status: "failed" | "dead" | "needs_review" | "running" | "succeeded",
  extra: Record<string, unknown> = {},
) {
  const { data, error } = await admin
    .from("automation_jobs")
    .insert({
      workspace_id: ws,
      type,
      payload: {},
      status,
      attempts: 3,
      idempotency_key: `test:${type}:${uniq()}`,
      last_error: "Something failed",
      finished_at: new Date().toISOString(),
      ...extra,
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

const jobRow = async (id: string) =>
  (await admin.from("automation_jobs").select("*").eq("id", id).single()).data!;

const retry = (user: TestUser, id: string) => user.db.rpc("retry_job", { p_job_id: id });

describe("retry_job", () => {
  it("queues a failed idempotent job again, audited", async () => {
    const id = await job("crm.sync", "dead");
    const { data, error } = await retry(operator, id);
    expect(error).toBeNull();
    expect(data).toEqual({ job_id: id });
    const row = await jobRow(id);
    expect(row).toMatchObject({
      status: "queued",
      attempts: 0,
      finished_at: null,
      manual_retries: 1,
      reviewed_by: operator.id,
    });
    const { data: audit } = await admin
      .from("audit_logs")
      .select("actor_id, after")
      .eq("action", "job.retry_requested")
      .eq("entity_id", id)
      .single();
    expect(audit).toMatchObject({ actor_id: operator.id, after: { type: "crm.sync" } });
  });

  it("refuses sends, bookings and connection tests", async () => {
    for (const type of ["email.send", "calendar.create", "integration.test"]) {
      for (const status of ["failed", "dead"] as const) {
        const id = await job(type, status);
        const { error } = await retry(owner, id);
        expect(error?.code, `${type} ${status}`).toBe("22023");
        expect((await jobRow(id)).status).toBe(status);
      }
    }
  });

  it("refuses jobs that are held, running or done", async () => {
    for (const status of ["needs_review", "running", "succeeded"] as const) {
      const { error } = await retry(owner, await job("crm.sync", status));
      expect(error?.code, status).toBe("22023");
    }
  });

  it("is for sales operators and up in the job's workspace", async () => {
    const id = await job("lead.qualify", "failed");
    expect((await retry(viewer, id)).error?.code).toBe("42501");
    expect((await retry(stranger, id)).error?.code).toBe("42501");
    expect((await jobRow(id)).status).toBe("failed");
  });

  it("stops after five manual retries", async () => {
    const id = await job("gmail.ingest", "failed", { manual_retries: 5 });
    expect((await retry(owner, id)).error?.code).toBe("22023");
  });

  it("runs again after a retry and succeeds once the provider is back", async () => {
    const { data: lead } = await admin
      .from("leads")
      .insert({
        workspace_id: ws,
        full_name: "Dana Reyes",
        email: `dana-${uniq()}@example.com`,
        source: "manual",
        qualification: "hot",
      })
      .select("id")
      .single();
    const id = await job("crm.sync", "dead", {
      lead_id: lead!.id,
      payload: { leadId: lead!.id, trigger: "manual" },
    });
    let calls = 0;
    const crm: CrmAdapter = {
      name: "hubspot",
      simulated: false,
      async upsertContact() {
        calls++;
        if (calls === 1) throw new CrmError("unavailable", "HubSpot is down.");
        return {
          provider: "hubspot",
          simulated: false,
          contactId: "1001",
          action: "created",
          companyId: null,
          companyAction: "skipped",
        };
      },
    };
    expect((await retry(operator, id)).error).toBeNull();
    // Transient error: back in the queue with a jittered delay of 30–60 s.
    const before = Date.now();
    expect(await runJob(id, { crm })).toBe("queued");
    const delay = (Date.parse((await jobRow(id)).next_run_at) - before) / 1000;
    expect(delay).toBeGreaterThanOrEqual(29);
    expect(delay).toBeLessThanOrEqual(61);
    await admin
      .from("automation_jobs")
      .update({ next_run_at: new Date(Date.now() - 1000).toISOString() })
      .eq("id", id);
    expect(await runJob(id, { crm })).toBe("succeeded");
  });
});

describe("dismiss_job", () => {
  it("takes a failed or held job out of the queue, once", async () => {
    const id = await job("email.send", "needs_review");
    expect((await viewer.db.rpc("dismiss_job", { p_job_id: id })).error?.code).toBe("42501");
    expect((await operator.db.rpc("dismiss_job", { p_job_id: id })).error).toBeNull();
    expect((await operator.db.rpc("dismiss_job", { p_job_id: id })).error).toBeNull();
    const row = await jobRow(id);
    expect(row.reviewed_by).toBe(operator.id);
    expect(row.status).toBe("needs_review");
    const { count } = await admin
      .from("audit_logs")
      .select("id", { count: "exact", head: true })
      .eq("action", "job.dismissed")
      .eq("entity_id", id);
    expect(count).toBe(1);
  });
});

describe("jobs table", () => {
  it("members may enqueue only the types the app inserts for them", async () => {
    for (const type of ["calendar.create", "calendar.cancel", "crm.sync", "recovery.sweep"]) {
      const { error } = await operator.db.from("automation_jobs").insert({
        workspace_id: ws,
        type,
        payload: {},
        idempotency_key: `direct:${uniq()}`,
        created_by: operator.id,
      });
      expect(error?.code, type).toBe("42501");
    }
  });

  it("members can't call the recovery or pruning functions", async () => {
    expect(
      (await owner.db.rpc("recover_failed_jobs", { p_workspace_id: ws })).error,
    ).not.toBeNull();
    expect((await owner.db.rpc("prune_operational_data", {})).error).not.toBeNull();
  });
});

describe("workflow G: recovery pass", () => {
  it("queues dead idempotent jobs once, leaves the rest to a person, notifies admins", async () => {
    // Start from a clean slate for this workspace.
    await admin
      .from("automation_jobs")
      .update({ reviewed_at: new Date().toISOString() })
      .eq("workspace_id", ws)
      .in("status", ["failed", "dead", "needs_review"]);

    const deadSync = await job("crm.sync", "dead");
    const failedQualify = await job("lead.qualify", "failed");
    const heldSend = await job("email.send", "needs_review");
    const deadBooking = await job("calendar.create", "dead");
    const alreadyRetried = await job("crm.sync", "dead", { auto_retries: 1 });

    const { data: sweep, error } = await admin
      .from("automation_jobs")
      .insert({
        workspace_id: ws,
        type: "recovery.sweep",
        payload: {},
        idempotency_key: `rs:${uniq()}`,
      })
      .select("id")
      .single();
    expect(error).toBeNull();
    expect(await runJob(sweep!.id)).toBe("succeeded");

    const synced = await jobRow(deadSync);
    expect(synced).toMatchObject({ status: "queued", attempts: 0, auto_retries: 1 });
    const wait = (Date.parse(synced.next_run_at) - Date.now()) / 60_000;
    expect(wait).toBeGreaterThan(13);
    expect(wait).toBeLessThanOrEqual(15);

    for (const [id, status] of [
      [failedQualify, "failed"],
      [heldSend, "needs_review"],
      [deadBooking, "dead"],
      [alreadyRetried, "dead"],
    ] as const) {
      const row = await jobRow(id);
      expect(row.status, id).toBe(status);
      expect(row.recovery_checked_at, id).not.toBeNull();
    }

    const { data: run } = await admin
      .from("workflow_executions")
      .select("id, status, trigger, execution_events(step_key, status)")
      .eq("job_id", sweep!.id)
      .single();
    expect(run).toMatchObject({ status: "needs_review", trigger: "schedule" });
    expect(run!.execution_events.map((e) => [e.step_key, e.status]).sort()).toEqual(
      [
        ["detect_failed_jobs", "succeeded"],
        ["mark_needs_review", "succeeded"],
        ["notify_admin", "succeeded"],
        ["retry_safe_jobs", "succeeded"],
      ].sort(),
    );

    const { data: notes } = await admin
      .from("notifications")
      .select("user_id, title")
      .eq("workspace_id", ws)
      .eq("type", "recovery.needs_person");
    expect(notes!.map((n) => n.user_id)).toEqual([owner.id]);
    expect(notes![0]!.title).toBe("4 failed jobs need a person");

    // A second pass finds nothing new and records nothing.
    const { data: again } = await admin
      .from("automation_jobs")
      .insert({
        workspace_id: ws,
        type: "recovery.sweep",
        payload: {},
        idempotency_key: `rs:${uniq()}`,
      })
      .select("id")
      .single();
    expect(await runJob(again!.id)).toBe("succeeded");
    const { count } = await admin
      .from("workflow_executions")
      .select("id", { count: "exact", head: true })
      .eq("job_id", again!.id);
    expect(count).toBe(0);
  });
});

describe("pruning", () => {
  it("drops old webhook receipts and rate-limit windows, keeps recent ones", async () => {
    const old = new Date(Date.now() - 40 * 86_400_000).toISOString();
    const oldKey = `old-${uniq()}-receipt`;
    const newKey = `new-${uniq()}-receipt`;
    // One row per insert: a bulk insert would send null for the missing column.
    const now = new Date().toISOString();
    for (const [key, at] of [
      [oldKey, old],
      [newKey, now],
    ] as const) {
      const { error } = await admin
        .from("webhook_receipts")
        .insert({ source: "lead_webhook", idempotency_key: key, received_at: at });
      expect(error).toBeNull();
    }
    const bucket = `test-bucket-${uniq()}`;
    for (const at of [old, now]) {
      const { error } = await admin
        .from("rate_limit_buckets")
        .insert({ key: bucket, window_start: at, count: 1 });
      expect(error).toBeNull();
    }

    const { data, error } = await admin.rpc("prune_operational_data", {});
    expect(error).toBeNull();
    expect((data as { webhook_receipts: number }).webhook_receipts).toBeGreaterThanOrEqual(1);

    const { data: receipts } = await admin
      .from("webhook_receipts")
      .select("idempotency_key")
      .in("idempotency_key", [oldKey, newKey]);
    expect(receipts!.map((r) => r.idempotency_key)).toEqual([newKey]);
    const { count } = await admin
      .from("rate_limit_buckets")
      .select("key", { count: "exact", head: true })
      .eq("key", bucket);
    expect(count).toBe(1);

    expect(
      (await admin.rpc("prune_operational_data", { p_receipts_older_than: "1 hour" })).error?.code,
    ).toBe("22023");
  });
});

describe("AI run limit", () => {
  it("applies to every workspace, not only demos", async () => {
    // Fill this hour's window for the workspace, then queue a qualification.
    const window = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000).toISOString();
    await admin
      .from("rate_limit_buckets")
      .upsert({ key: `ai-runs:${ws}`, window_start: window, count: 300 });
    const { error } = await operator.db.from("automation_jobs").insert({
      workspace_id: ws,
      type: "lead.qualify",
      payload: {},
      idempotency_key: `limit:${uniq()}`,
      created_by: operator.id,
    });
    expect(error?.code).toBe("54000");
    await admin.from("rate_limit_buckets").delete().eq("key", `ai-runs:${ws}`);
  });
});

describe("lead webhook per-IP limit", () => {
  it("refuses a client over its budget before checking the signature", async () => {
    const { ingestWebhookLead, LEAD_WEBHOOK_PER_IP_PER_MINUTE } =
      await import("@/services/ingestion/webhook-leads");
    const { ipRateLimitKey } = await import("@/lib/security/client-ip");
    const ip = `203.0.113.${Math.floor(Math.random() * 200) + 1}`;
    const window = new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString();
    await admin.from("rate_limit_buckets").upsert({
      key: ipRateLimitKey("lead-webhook", ip),
      window_start: window,
      count: LEAD_WEBHOOK_PER_IP_PER_MINUTE,
    });
    const result = await ingestWebhookLead(admin, {
      workspaceId: ws,
      rawBody: "{}",
      headers: new Headers({ "x-forwarded-for": ip }),
      masterSecret: "x".repeat(40),
    });
    expect(result.status).toBe(429);

    // Another client is unaffected (it gets as far as the signature check).
    const other = await ingestWebhookLead(admin, {
      workspaceId: ws,
      rawBody: "{}",
      headers: new Headers({ "x-forwarded-for": "198.51.100.7" }),
      masterSecret: "x".repeat(40),
    });
    expect(other.status).toBe(401);
  });
});
