import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtureProvider } from "@/lib/ai/fixture";
import {
  InboxError,
  type InboxAdapter,
  type InboxMessage,
} from "@/lib/integrations/gmail-inbox/types";
import { runJob } from "@/services/jobs/worker";
import type { Json } from "@/types/database.types";
import {
  addMember,
  admin,
  cleanup,
  createUser,
  createWorkspaceFor,
  type TestUser,
} from "./helpers";

/**
 * M16: Gmail ingestion (workflow F) and CSV import. Re-ingesting a message is
 * a no-op; invalid CSV rows are skipped; re-importing a file creates nothing.
 */

afterAll(cleanup);

let owner: TestUser, operator: TestUser, viewer: TestUser, stranger: TestUser;
let ws: string;

beforeAll(async () => {
  owner = await createUser("ing-owner");
  operator = await createUser("ing-operator");
  viewer = await createUser("ing-viewer");
  stranger = await createUser("ing-stranger");
  ws = await createWorkspaceFor(owner, "Ingestion");
  await createWorkspaceFor(stranger, "Ingestion other");
  await addMember(ws, operator, "sales_operator");
  await addMember(ws, viewer, "viewer");
});

const uniq = () => randomUUID().slice(0, 8);

function msg(over: Partial<InboxMessage> & { id: string }): InboxMessage {
  return {
    threadId: over.id,
    fromEmail: `buyer-${uniq()}@acme-${uniq()}.example`,
    fromName: "Riley Chen",
    subject: "Pricing question",
    receivedAt: new Date("2026-12-18T10:00:00Z"),
    text: "Hi, could we get a demo and pricing for our team?\n— Riley Chen, VP Sales, Acme Freight",
    ...over,
  };
}

/** A fake mailbox standing in for the Gmail label. */
function fakeInbox(messages: InboxMessage[], opts: { failRead?: InboxError } = {}) {
  let reads = 0;
  const inbox: InboxAdapter = {
    name: "gmail",
    simulated: false,
    label: "leadpilot-inbound",
    async listMessages(max) {
      return messages.slice(0, max).map((m) => ({ id: m.id, threadId: m.threadId }));
    },
    async getMessage(id) {
      reads++;
      if (opts.failRead) throw opts.failRead;
      const m = messages.find((x) => x.id === id);
      if (!m) throw new InboxError("not_found", "gone");
      return m;
    },
  };
  return { inbox, reads: () => reads };
}

async function queueCheck(user: TestUser = operator) {
  const { data, error } = await user.db
    .from("automation_jobs")
    .insert({
      workspace_id: ws,
      type: "gmail.ingest",
      payload: { trigger: "manual" },
      idempotency_key: `gmail.ingest:${uniq()}`,
      max_attempts: 3,
      created_by: user.id,
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

const count = async (
  table: "leads" | "inbound_messages" | "ai_usage_events",
  filter: Record<string, string>,
) => {
  let q = admin.from(table).select("id", { count: "exact", head: true }).eq("workspace_id", ws);
  for (const [k, v] of Object.entries(filter)) q = q.eq(k, v);
  const { count: n, error } = await q;
  if (error) throw error;
  return n ?? 0;
};

describe("Gmail ingestion job", () => {
  it("creates leads from inquiries, records the rest, and a second check is a no-op", async () => {
    const existingEmail = `known-${uniq()}@known.example`;
    await operator.db.from("leads").insert({
      workspace_id: ws,
      full_name: "Known Lead",
      email: existingEmail,
      source: "manual",
      created_by: operator.id,
    });
    const tag = uniq();
    const messages = [
      msg({ id: `m1${tag}` }),
      msg({
        id: `m2${tag}`,
        fromEmail: `news-${tag}@digest.example`,
        subject: "Weekly digest",
        text: "Top stories. Unsubscribe anytime.",
      }),
      msg({ id: `m3${tag}`, fromEmail: existingEmail.toUpperCase() }),
      msg({ id: `m4${tag}`, fromEmail: null }),
    ];
    const fake = fakeInbox(messages);

    const job1 = await queueCheck();
    expect(await runJob(job1, { inbox: fake.inbox, aiProvider: fixtureProvider })).toBe(
      "succeeded",
    );
    const { data: rows } = await admin
      .from("inbound_messages")
      .select("message_id, status, lead_id, provider, reason")
      .eq("workspace_id", ws)
      .like("message_id", `%${tag}`)
      .order("message_id");
    expect(rows!.map((r) => [r.message_id.slice(0, 2), r.status])).toEqual([
      ["m1", "created"],
      ["m2", "not_a_lead"],
      ["m3", "duplicate"],
      ["m4", "failed"],
    ]);
    expect(rows!.every((r) => r.provider === "gmail")).toBe(true);

    const { data: lead } = await admin
      .from("leads")
      .select("source, external_source_id, full_name, job_title, company_name, message")
      .eq("id", rows![0]!.lead_id!)
      .single();
    expect(lead).toMatchObject({
      source: "gmail",
      external_source_id: `m1${tag}`,
      full_name: "Riley Chen",
      job_title: "VP Sales",
      company_name: "Acme Freight",
    });
    expect(lead!.message).toContain("Subject: Pricing question");
    // The duplicate points at the existing lead; qualification was queued only for the new one.
    const { data: known } = await admin
      .from("leads")
      .select("id")
      .eq("workspace_id", ws)
      .eq("email_normalized", existingEmail)
      .single();
    expect(rows![2]!.lead_id).toBe(known!.id);
    const { data: qualify } = await admin
      .from("automation_jobs")
      .select("lead_id")
      .eq("workspace_id", ws)
      .eq("type", "lead.qualify");
    expect(qualify!.map((j) => j.lead_id)).toContain(rows![0]!.lead_id);
    expect(qualify!.map((j) => j.lead_id)).not.toContain(known!.id);

    // One workflow F run per message, four recorded steps each.
    const { data: execs } = await admin
      .from("workflow_executions")
      .select("status, execution_events(step_key, status)")
      .eq("job_id", job1)
      .order("sequence", { referencedTable: "execution_events" });
    expect(execs).toHaveLength(4);
    for (const e of execs!) {
      expect(e.status).toBe("succeeded");
      expect(e.execution_events.map((s) => s.step_key)).toEqual([
        "receive",
        "validate_payload",
        "deduplicate",
        "create_lead",
      ]);
    }
    const usage = await count("ai_usage_events", { request_type: "extraction" });
    expect(usage).toBe(3); // m4 has no sender: no AI call

    // Same messages again: nothing read, nothing created, no AI spent.
    const leadsBefore = await count("leads", {});
    const readsBefore = fake.reads();
    const job2 = await queueCheck();
    expect(await runJob(job2, { inbox: fake.inbox, aiProvider: fixtureProvider })).toBe(
      "succeeded",
    );
    expect(fake.reads()).toBe(readsBefore);
    expect(await count("leads", {})).toBe(leadsBefore);
    expect(await count("ai_usage_events", { request_type: "extraction" })).toBe(usage);
    const { count: runs } = await admin
      .from("workflow_executions")
      .select("id", { count: "exact", head: true })
      .eq("job_id", job2);
    expect(runs).toBe(0);
  });

  it("fails without retry when Gmail refuses access, and retries when it is unavailable", async () => {
    const denied = fakeInbox([msg({ id: `d${uniq()}` })], {
      failRead: new InboxError("auth", "Gmail refused access."),
    });
    const job = await queueCheck();
    expect(await runJob(job, { inbox: denied.inbox, aiProvider: fixtureProvider })).toBe("failed");

    const down = fakeInbox([msg({ id: `u${uniq()}` })], {
      failRead: new InboxError("unavailable", "Gmail is down."),
    });
    const job2 = await queueCheck();
    expect(await runJob(job2, { inbox: down.inbox, aiProvider: fixtureProvider })).toBe("queued");
  });
});

describe("record_inbound_message", () => {
  const record = (
    id: string,
    lead: Record<string, unknown> | null = {
      full_name: "Sam Park",
      email: `sam-${id}@park.example`,
    },
  ) =>
    admin.rpc("record_inbound_message", {
      p_workspace_id: ws,
      p_provider: "gmail",
      p_message: { message_id: id, from_email: `sam-${id}@park.example`, subject: "Hi" },
      p_lead: lead as Json,
      p_status: lead ? "created" : "not_a_lead",
    });

  it("is a no-op for a message it has already recorded, even concurrently", async () => {
    const id = `c${uniq()}`;
    const results = await Promise.all([record(id), record(id), record(id)]);
    const statuses = results.map((r) => (r.data as { status: string }).status).sort();
    expect(statuses).toEqual(["already_processed", "already_processed", "created"]);
    expect(await count("inbound_messages", { message_id: id })).toBe(1);
    expect(await count("leads", { external_source_id: id })).toBe(1);
  });

  it("rejects a lead-less message unless it is not_a_lead or failed", async () => {
    const { error } = await admin.rpc("record_inbound_message", {
      p_workspace_id: ws,
      p_provider: "gmail",
      p_message: { message_id: `x${uniq()}` },
      p_lead: null,
      p_status: "created",
    });
    expect(error?.code).toBe("22023");
  });

  it("is service-role only; members read, nobody writes directly", async () => {
    const { error } = await operator.db.rpc("record_inbound_message", {
      p_workspace_id: ws,
      p_provider: "gmail",
      p_message: { message_id: `z${uniq()}` },
      p_lead: null,
      p_status: "not_a_lead",
    });
    expect(error?.code).toBe("42501");
    const { error: insertError } = await operator.db.from("inbound_messages").insert({
      workspace_id: ws,
      provider: "gmail",
      message_id: `z${uniq()}`,
      status: "created",
    });
    expect(insertError?.code).toBe("42501");
    const { data: seen } = await viewer.db
      .from("inbound_messages")
      .select("id")
      .eq("workspace_id", ws);
    expect(seen!.length).toBeGreaterThan(0);
    const { data: other } = await stranger.db
      .from("inbound_messages")
      .select("id")
      .eq("workspace_id", ws);
    expect(other).toEqual([]);
  });
});

describe("import_csv_leads", () => {
  const rows = (tag: string) => [
    {
      row: 2,
      full_name: "Ana Ruiz",
      email: `ana-${tag}@ruiz.example`,
      company_name: "Ruiz Co",
      company_domain: `ruiz-${tag}.example`,
      urgency: "high",
    },
    {
      row: 3,
      full_name: "Ben Ito",
      email: `ben-${tag}@ito.example`,
      company_name: "Ito",
      urgency: "unknown",
    },
    { row: 4, full_name: "Bad Email", email: "nope", urgency: "unknown" },
    { row: 5, full_name: "", email: `blank-${tag}@x.example`, urgency: "unknown" },
  ];

  it("imports valid rows, skips invalid ones, and a second import creates nothing", async () => {
    const tag = uniq();
    const first = await operator.db.rpc("import_csv_leads", {
      p_workspace_id: ws,
      p_rows: rows(tag),
      p_file_name: "list.csv",
    });
    expect(first.error).toBeNull();
    expect(first.data).toMatchObject({ created: 2, duplicates: 0, skipped: 2 });
    const results = (first.data as { results: { row: number; status: string }[] }).results;
    expect(results.map((r) => [r.row, r.status])).toEqual([
      [2, "created"],
      [3, "created"],
      [4, "skipped"],
      [5, "skipped"],
    ]);

    const { data: lead } = await admin
      .from("leads")
      .select("source, urgency, company_id, owner_id, created_by")
      .eq("workspace_id", ws)
      .eq("email_normalized", `ana-${tag}@ruiz.example`)
      .single();
    expect(lead).toMatchObject({
      source: "csv",
      urgency: "high",
      owner_id: operator.id,
      created_by: operator.id,
    });
    expect(lead!.company_id).not.toBeNull();

    const again = await operator.db.rpc("import_csv_leads", {
      p_workspace_id: ws,
      p_rows: rows(tag),
      p_file_name: "list.csv",
    });
    expect(again.data).toMatchObject({ created: 0, duplicates: 2, skipped: 2 });

    // Imports are audited, and imported leads are not qualified automatically.
    const { data: audit } = await admin
      .from("audit_logs")
      .select("after")
      .eq("workspace_id", ws)
      .eq("action", "lead.import");
    expect(audit!.length).toBeGreaterThanOrEqual(2);
    const { data: ana } = await admin
      .from("leads")
      .select("id")
      .eq("email_normalized", `ana-${tag}@ruiz.example`)
      .single();
    const { data: jobs } = await admin
      .from("automation_jobs")
      .select("id")
      .eq("type", "lead.qualify")
      .eq("lead_id", ana!.id);
    expect(jobs).toEqual([]);
  });

  it("needs sales_operator and membership", async () => {
    const tag = uniq();
    const asViewer = await viewer.db.rpc("import_csv_leads", {
      p_workspace_id: ws,
      p_rows: rows(tag),
    });
    expect(asViewer.error?.code).toBe("42501");
    const asStranger = await stranger.db.rpc("import_csv_leads", {
      p_workspace_id: ws,
      p_rows: rows(tag),
    });
    expect(asStranger.error?.code).toBe("42501");
    expect(await count("leads", { email_normalized: `ana-${tag}@ruiz.example` })).toBe(0);
  });

  it("rejects empty and oversized batches", async () => {
    const empty = await operator.db.rpc("import_csv_leads", { p_workspace_id: ws, p_rows: [] });
    expect(empty.error?.code).toBe("22023");
    const big = Array.from({ length: 501 }, (_, i) => ({
      row: i + 2,
      full_name: "X",
      email: `x${i}@x.example`,
    }));
    const tooMany = await operator.db.rpc("import_csv_leads", { p_workspace_id: ws, p_rows: big });
    expect(tooMany.error?.code).toBe("22023");
  });

  it("cannot be used to call the internal lead helper directly", async () => {
    const { error } = await operator.db.rpc("create_imported_lead", {
      p_ws: ws,
      p_lead: { full_name: "X", email: `x-${uniq()}@x.example` },
      p_source: "csv",
    });
    expect(error?.code).toBe("42501");
  });
});
