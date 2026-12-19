import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtureProvider } from "@/lib/ai/fixture";
import { CrmError, type CrmAdapter, type CrmContactInput } from "@/lib/integrations/hubspot/types";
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
 * M14: HubSpot sync (workflow C). Sync state is server-managed; a sync is
 * requested through request_crm_sync and recorded only by the worker.
 */

afterAll(cleanup);

let owner: TestUser, operator: TestUser, viewer: TestUser, stranger: TestUser;
let ws: string;

beforeAll(async () => {
  owner = await createUser("crm-owner");
  operator = await createUser("crm-operator");
  viewer = await createUser("crm-viewer");
  stranger = await createUser("crm-stranger");
  ws = await createWorkspaceFor(owner, "CRM sync");
  await createWorkspaceFor(stranger, "CRM other");
  await addMember(ws, operator, "sales_operator");
  await addMember(ws, viewer, "viewer");
});

const uniq = () => randomUUID().slice(0, 8);

async function newLead(extra: Record<string, unknown> = {}) {
  const { data: company, error: cError } = await operator.db
    .from("companies")
    .insert({ workspace_id: ws, name: "Northwind", domain: `nw-${uniq()}.example` })
    .select("id")
    .single();
  if (cError) throw cError;
  const { data, error } = await operator.db
    .from("leads")
    .insert({
      workspace_id: ws,
      company_id: company.id,
      full_name: "Dana Reyes",
      email: `dana-${uniq()}@example.com`,
      job_title: "VP Sales",
      source: "manual",
      message: "We miss follow-ups in a spreadsheet. Can we see a demo and pricing this quarter?",
      budget_text: "$1,500/month",
      urgency: "high",
      created_by: operator.id,
      ...extra,
    })
    .select("id, company_id")
    .single();
  if (error) throw error;
  return { leadId: data.id, companyId: data.company_id! };
}

async function requestSync(leadId: string, user: TestUser = operator, key = uniq()) {
  return user.db.rpc("request_crm_sync", {
    p_lead_id: leadId,
    p_idempotency_key: `crm.sync:${leadId}:${key}`,
  });
}

async function queueSync(leadId: string) {
  const { data, error } = await requestSync(leadId);
  if (error) throw error;
  return (data as { job_id: string }).job_id;
}

const leadState = async (leadId: string) =>
  (
    await admin
      .from("leads")
      .select("crm_sync_status, hubspot_contact_id, crm_synced_at")
      .eq("id", leadId)
      .single()
  ).data!;

/** A live-looking adapter that records what it was asked to do. */
function stubCrm(behavior: (input: CrmContactInput) => Promise<void> = async () => {}) {
  const inputs: CrmContactInput[] = [];
  const crm: CrmAdapter = {
    name: "hubspot",
    simulated: false,
    async upsertContact(input) {
      inputs.push(input);
      await behavior(input);
      return {
        provider: "hubspot",
        simulated: false,
        contactId: input.knownContactId ?? "1001",
        action: input.knownContactId ? "updated" : "created",
        companyId: input.company?.knownId ?? "2002",
        companyAction: input.company?.knownId ? "known" : "created",
      };
    },
  };
  return { crm, inputs };
}

describe("requesting a sync", () => {
  it("queues one crm.sync job per lead and marks it pending", async () => {
    const { leadId } = await newLead();
    const first = await requestSync(leadId, operator, "same-click");
    expect(first.error).toBeNull();
    expect(first.data).toMatchObject({ reused: false });
    const again = await requestSync(leadId, operator, "other-click");
    expect(again.data).toMatchObject({
      reused: true,
      job_id: (first.data as { job_id: string }).job_id,
    });

    const { data: jobs } = await admin
      .from("automation_jobs")
      .select("type, status, payload, created_by, max_attempts")
      .eq("lead_id", leadId);
    expect(jobs).toEqual([
      {
        type: "crm.sync",
        status: "queued",
        payload: { leadId, trigger: "manual" },
        created_by: operator.id,
        max_attempts: 5,
      },
    ]);
    expect((await leadState(leadId)).crm_sync_status).toBe("pending");
  });

  it("needs sales_operator in the lead's workspace, and a live lead", async () => {
    const { leadId } = await newLead();
    expect((await requestSync(leadId, viewer)).error?.code).toBe("42501");
    expect((await requestSync(leadId, stranger)).error?.code).toBe("42501");
    expect((await requestSync(randomUUID())).error?.code).toBe("P0002");

    await operator.db
      .from("leads")
      .update({ archived_at: new Date().toISOString() })
      .eq("id", leadId);
    expect((await requestSync(leadId)).error?.code).toBe("55000");
  });

  it("keeps sync state server-managed", async () => {
    const { leadId, companyId } = await newLead();
    for (const patch of [
      { crm_sync_status: "synced" },
      { hubspot_contact_id: "123" },
      { crm_synced_at: new Date().toISOString() },
    ]) {
      const { error } = await operator.db.from("leads").update(patch).eq("id", leadId);
      expect(error?.code, JSON.stringify(patch)).toBe("42501");
    }
    const link = await owner.db
      .from("companies")
      .update({ hubspot_company_id: "999" })
      .eq("id", companyId);
    expect(link.error?.code).toBe("42501");
    const forged = await owner.db
      .from("companies")
      .insert({ workspace_id: ws, name: "Forged", hubspot_company_id: "999" });
    expect(forged.error?.code).toBe("42501");
    // Company facts stay editable.
    const rename = await operator.db
      .from("companies")
      .update({ name: "Northwind Ltd" })
      .eq("id", companyId);
    expect(rename.error).toBeNull();

    const record = await owner.db.rpc("record_crm_sync", { p_lead_id: leadId, p_status: "synced" });
    expect(record.error?.code).toBe("42501");
  });
});

describe("crm.sync job", () => {
  it("simulates without a HubSpot token, labeled as simulated", async () => {
    const { leadId, companyId } = await newLead();
    const jobId = await queueSync(leadId);
    expect(await runJob(jobId)).toBe("succeeded");

    const lead = await leadState(leadId);
    expect(lead.crm_sync_status).toBe("simulated");
    expect(lead.hubspot_contact_id).toMatch(/^sim-contact-/);
    expect(lead.crm_synced_at).not.toBeNull();
    const { data: company } = await admin
      .from("companies")
      .select("hubspot_company_id")
      .eq("id", companyId)
      .single();
    expect(company?.hubspot_company_id).toMatch(/^sim-company-/);

    const { data: run } = await admin
      .from("workflow_executions")
      .select("status, trigger, is_simulated, execution_events(step_key, status, detail)")
      .eq("job_id", jobId)
      .order("sequence", { referencedTable: "execution_events" })
      .single();
    expect(run).toMatchObject({ status: "succeeded", trigger: "manual", is_simulated: true });
    expect(run!.execution_events.map((e) => [e.step_key, e.status])).toEqual([
      ["map_fields", "succeeded"],
      ["upsert_contact", "succeeded"],
    ]);
    const mapped = run!.execution_events.find((e) => e.step_key === "map_fields")!.detail as {
      properties: string[];
    };
    // Field names only: no lead values in the run log.
    expect(mapped.properties).toEqual(
      expect.arrayContaining(["email", "firstname", "lastname", "jobtitle", "company", "website"]),
    );

    const { data: audit } = await admin
      .from("audit_logs")
      .select("actor_type, after")
      .eq("entity_id", leadId)
      .eq("action", "lead.crm_sync");
    expect(audit).toEqual([
      {
        actor_type: "system",
        after: {
          status: "simulated",
          action: "created",
          company: "created",
          provider: "simulated",
        },
      },
    ]);
  });

  it("stores HubSpot ids and reuses them on the next sync (one contact)", async () => {
    const { leadId, companyId } = await newLead();
    const stub = stubCrm();
    expect(await runJob(await queueSync(leadId), { crm: stub.crm })).toBe("succeeded");
    expect(await leadState(leadId)).toMatchObject({
      crm_sync_status: "synced",
      hubspot_contact_id: "1001",
    });

    expect(await runJob(await queueSync(leadId), { crm: stub.crm })).toBe("succeeded");
    expect(stub.inputs[0]).toMatchObject({ knownContactId: null, company: { knownId: null } });
    expect(stub.inputs[1]).toMatchObject({ knownContactId: "1001", company: { knownId: "2002" } });
    const { data: company } = await admin
      .from("companies")
      .select("hubspot_company_id")
      .eq("id", companyId)
      .single();
    expect(company?.hubspot_company_id).toBe("2002");
  });

  it("fails without retrying when HubSpot refuses the token", async () => {
    const { leadId } = await newLead();
    const stub = stubCrm(async () => {
      throw new CrmError("auth", "HubSpot refused the access token (HTTP 401).");
    });
    const jobId = await queueSync(leadId);
    expect(await runJob(jobId, { crm: stub.crm })).toBe("failed");

    const { data: job } = await admin
      .from("automation_jobs")
      .select("status, attempts, last_error")
      .eq("id", jobId)
      .single();
    expect(job).toEqual({
      status: "failed",
      attempts: 1,
      last_error: "HubSpot refused the access token (HTTP 401).",
    });
    expect((await leadState(leadId)).crm_sync_status).toBe("failed");
    const { data: run } = await admin
      .from("workflow_executions")
      .select("status, error")
      .eq("job_id", jobId)
      .single();
    expect(run).toEqual({
      status: "failed",
      error: "HubSpot refused the access token (HTTP 401).",
    });
  });

  it("retries rate limits, then marks the lead failed when attempts run out", async () => {
    const { leadId } = await newLead();
    const stub = stubCrm(async () => {
      throw new CrmError("rate_limited", "HubSpot rate limit reached.");
    });
    const jobId = await queueSync(leadId);
    await admin.from("automation_jobs").update({ max_attempts: 2 }).eq("id", jobId);

    expect(await runJob(jobId, { crm: stub.crm })).toBe("queued");
    expect((await leadState(leadId)).crm_sync_status).toBe("pending");

    await admin
      .from("automation_jobs")
      .update({ next_run_at: new Date(Date.now() - 60_000).toISOString() })
      .eq("id", jobId);
    expect(await runJob(jobId, { crm: stub.crm })).toBe("dead");
    expect((await leadState(leadId)).crm_sync_status).toBe("failed");
  });
});

describe("after qualification", () => {
  it("queues and runs a sync for Hot and Warm leads", async () => {
    const { leadId } = await newLead();
    const { data: q, error } = await operator.db
      .from("automation_jobs")
      .insert({
        workspace_id: ws,
        type: "lead.qualify",
        payload: { leadId },
        idempotency_key: `lead.qualify:${leadId}:${uniq()}`,
        lead_id: leadId,
        created_by: operator.id,
      })
      .select("id")
      .single();
    if (error) throw error;
    expect(await runJob(q.id, { aiProvider: fixtureProvider })).toBe("succeeded");

    const { data: lead } = await admin
      .from("leads")
      .select("qualification, crm_sync_status")
      .eq("id", leadId)
      .single();
    const { data: syncJobs } = await admin
      .from("automation_jobs")
      .select("status, payload, created_by")
      .eq("lead_id", leadId)
      .eq("type", "crm.sync");
    // The fixture scores this lead Warm.
    expect(["hot", "warm"]).toContain(lead!.qualification);
    expect(syncJobs).toEqual([
      { status: "succeeded", payload: { leadId, trigger: "qualified" }, created_by: operator.id },
    ]);
    expect(lead!.crm_sync_status).toBe("simulated");
    const { data: run } = await admin
      .from("workflow_executions")
      .select("trigger")
      .eq("lead_id", leadId)
      .eq("workflow_key", "crm_sync")
      .single();
    expect(run?.trigger).toBe("system");
  });
});
