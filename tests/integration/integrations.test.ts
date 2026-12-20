import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ConnectionTestResult } from "@/lib/integrations/connection-test";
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
 * M17: integration center. Only admins can request a connection test, only
 * the worker (service role) records results, and nobody can write the
 * integrations table directly.
 */

afterAll(cleanup);

let owner: TestUser, adminUser: TestUser, operator: TestUser, viewer: TestUser, stranger: TestUser;
let ws: string;

beforeAll(async () => {
  owner = await createUser("int-owner");
  adminUser = await createUser("int-admin");
  operator = await createUser("int-operator");
  viewer = await createUser("int-viewer");
  stranger = await createUser("int-stranger");
  ws = await createWorkspaceFor(owner, "Integrations");
  await createWorkspaceFor(stranger, "Integrations other");
  await addMember(ws, adminUser, "admin");
  await addMember(ws, operator, "sales_operator");
  await addMember(ws, viewer, "viewer");
});

const request = (user: TestUser, provider: string, workspace = ws) =>
  user.db.rpc("request_integration_test", { p_workspace_id: workspace, p_provider: provider });

async function finishJobs() {
  await admin
    .from("automation_jobs")
    .update({ status: "succeeded" })
    .eq("workspace_id", ws)
    .eq("type", "integration.test")
    .in("status", ["queued", "running"]);
}

describe("request_integration_test", () => {
  it("is for admins of the workspace only", async () => {
    for (const user of [operator, viewer]) {
      const { error } = await request(user, "hubspot");
      expect(error?.code, "member below admin").toBe("42501");
    }
    const { error } = await request(stranger, "hubspot");
    expect(error).not.toBeNull();
    const { error: other } = await request(
      adminUser,
      "hubspot",
      (await admin.from("workspaces").select("id").neq("id", ws).limit(1).single()).data!.id,
    );
    expect(other).not.toBeNull();
  });

  it("rejects unknown providers", async () => {
    const { error } = await request(adminUser, "salesforce");
    expect(error?.code).toBe("22023");
  });

  it("queues one job per provider and reuses an active one", async () => {
    const first = await request(adminUser, "n8n");
    expect(first.error).toBeNull();
    const a = first.data as { job_id: string; reused: boolean };
    expect(a.reused).toBe(false);
    const second = await request(owner, "n8n");
    expect(second.data).toEqual({ job_id: a.job_id, reused: true });

    const { data: job } = await admin
      .from("automation_jobs")
      .select("*")
      .eq("id", a.job_id)
      .single();
    expect(job).toMatchObject({
      type: "integration.test",
      payload: { provider: "n8n" },
      max_attempts: 1,
      created_by: adminUser.id,
    });

    const { data: audit } = await admin
      .from("audit_logs")
      .select("actor_id, actor_type, action")
      .eq("workspace_id", ws)
      .eq("action", "integration.test_requested");
    expect(audit).toEqual(
      expect.arrayContaining([
        { actor_id: adminUser.id, actor_type: "user", action: "integration.test_requested" },
      ]),
    );
    await finishJobs();
  });

  it("members can't enqueue the job directly", async () => {
    const { error } = await owner.db.from("automation_jobs").insert({
      workspace_id: ws,
      type: "integration.test",
      payload: { provider: "hubspot" },
      idempotency_key: `direct-${Date.now()}`,
    });
    // Row-level security refuses it (the policy excludes this job type).
    expect(error?.code).toBe("42501");
  });
});

describe("integrations table", () => {
  it("can't be written by members, even owners", async () => {
    const insert = await owner.db
      .from("integrations")
      .insert({ workspace_id: ws, provider: "hubspot", mode: "live", status: "connected" });
    expect(insert.error).not.toBeNull();

    await admin
      .from("integrations")
      .upsert(
        { workspace_id: ws, provider: "gmail", mode: "live", status: "disconnected" },
        { onConflict: "workspace_id,provider" },
      );
    const update = await owner.db
      .from("integrations")
      .update({ status: "connected" })
      .eq("workspace_id", ws)
      .eq("provider", "gmail")
      .select();
    expect(update.error !== null || (update.data ?? []).length === 0).toBe(true);
    const { data } = await admin
      .from("integrations")
      .select("status")
      .eq("workspace_id", ws)
      .eq("provider", "gmail")
      .single();
    expect(data?.status).toBe("disconnected");
  });

  it("record_integration_test is for the service role only", async () => {
    const { error } = await owner.db.rpc("record_integration_test", {
      p_workspace_id: ws,
      p_provider: "hubspot",
      p_demo: false,
      p_ok: true,
      p_message: "ok",
    });
    expect(error).not.toBeNull();
  });
});

describe("integration.test job", () => {
  async function run(provider: string, result: ConnectionTestResult) {
    const { data, error } = await request(adminUser, provider);
    expect(error).toBeNull();
    const { job_id } = data as { job_id: string };
    const status = await runJob(job_id, { connectionTest: async () => result });
    expect(status).toBe("succeeded");
    const { data: row } = await admin
      .from("integrations")
      .select("mode, status, last_test_at, last_error, account_label")
      .eq("workspace_id", ws)
      .eq("provider", provider)
      .maybeSingle();
    return row;
  }

  it("records a passing live test as connected", async () => {
    const row = await run("hubspot", {
      kind: "live",
      ok: true,
      message: "HubSpot accepted the token.",
      accountLabel: null,
    });
    expect(row).toMatchObject({ mode: "live", status: "connected", last_error: null });
    expect(row?.last_test_at).not.toBeNull();
  });

  it("records a failing live test as an error with its message", async () => {
    const row = await run("hubspot", {
      kind: "live",
      ok: false,
      message: "HubSpot refused the access token (HTTP 401).",
      accountLabel: null,
    });
    expect(row).toMatchObject({
      mode: "live",
      status: "error",
      last_error: "HubSpot refused the access token (HTTP 401).",
    });

    const { data: audit } = await admin
      .from("audit_logs")
      .select("actor_type, after")
      .eq("workspace_id", ws)
      .eq("action", "integration.tested")
      .order("created_at", { ascending: false })
      .limit(1)
      .single();
    expect(audit).toMatchObject({
      actor_type: "system",
      after: { provider: "hubspot", status: "error" },
    });
  });

  it("records a demo test as demo, never connected", async () => {
    const row = await run("anthropic", { kind: "demo", message: "Simulated test." });
    expect(row).toMatchObject({ mode: "demo", status: "demo" });
  });

  it("records nothing when there is nothing to test", async () => {
    const row = await run("google_calendar", { kind: "skipped", message: "Not configured." });
    expect(row).toBeNull();
  });
});
