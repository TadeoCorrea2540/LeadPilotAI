import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fixtureProvider } from "@/lib/ai/fixture";
import { contentHash } from "@/lib/email/compose";
import { EmailSendError, type EmailSender } from "@/lib/integrations/email/types";
import { simulatedEmailSender } from "@/lib/integrations/email/simulated";
import { runDueJobs, runJob } from "@/services/jobs/worker";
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
  owner = await createUser("e-owner");
  operator = await createUser("e-operator");
  viewer = await createUser("e-viewer");
  ws = await createWorkspaceFor(owner, "Email");
  await addMember(ws, operator, "sales_operator");
  await addMember(ws, viewer, "viewer");
  await admin
    .from("workspace_settings")
    .update({ offering: "A lead-response service that scores inbound leads within minutes." })
    .eq("workspace_id", ws);
  await admin.from("profiles").update({ display_name: "Sam Ortiz" }).eq("id", operator.id);
});

async function newLead() {
  const { data, error } = await operator.db
    .from("leads")
    .insert({
      workspace_id: ws,
      full_name: "Dana Reyes",
      email: `dana-${randomUUID().slice(0, 8)}@example.com`,
      job_title: "VP Sales",
      company_name: "Northwind",
      source: "manual",
      message: "We miss follow-ups in a spreadsheet. Can we see a demo this quarter?",
      created_by: operator.id,
    })
    .select("id, email")
    .single();
  if (error) throw error;
  return data;
}

async function generate(leadId: string, draftId: string | null = null, tone = "consultative") {
  const { data: job, error } = await operator.db
    .from("automation_jobs")
    .insert({
      workspace_id: ws,
      type: "ai.email_draft",
      payload: { leadId, tone, draftId },
      idempotency_key: `ai.email_draft:${leadId}:${randomUUID()}`,
      lead_id: leadId,
      max_attempts: 3,
      created_by: operator.id,
    })
    .select("id")
    .single();
  if (error) throw error;
  expect(await runJob(job.id, { aiProvider: fixtureProvider })).toBe("succeeded");
  const { data: draft } = await admin
    .from("email_drafts")
    .select("*")
    .eq("lead_id", leadId)
    .order("created_at", { ascending: false })
    .limit(1)
    .single();
  return draft!;
}

async function approve(draft: { id: string; version: number; content_hash: string }) {
  const { error } = await operator.db.rpc("approve_email_draft", {
    p_draft_id: draft.id,
    p_version: draft.version,
    p_content_hash: draft.content_hash,
  });
  expect(error).toBeNull();
}

async function requestSend(draft: { id: string; version: number; content_hash: string }) {
  return operator.db.rpc("request_email_send", {
    p_draft_id: draft.id,
    p_version: draft.version,
    p_content_hash: draft.content_hash,
  });
}

const spySender = (
  impl?: EmailSender["send"],
): EmailSender & { send: ReturnType<typeof vi.fn> } => ({
  name: "gmail",
  simulated: false,
  send: vi.fn(impl ?? ((e) => simulatedEmailSender.send(e))),
});

async function draftStatus(id: string) {
  const { data } = await admin
    .from("email_drafts")
    .select("status, last_error, delivery_provider, sent_at")
    .eq("id", id)
    .single();
  return data!;
}

describe("drafts are written only by the server", () => {
  it("operators cannot insert or update drafts, or enqueue sends directly", async () => {
    const lead = await newLead();
    const draft = await generate(lead.id);

    const insert = await operator.db
      .from("email_drafts")
      .insert({ workspace_id: ws, lead_id: lead.id, subject: "Hi", body: "Body" });
    expect(insert.error?.code).toBe("42501");

    for (const patch of [
      { status: "approved" },
      { status: "sent" },
      { validation_flags: [] },
      { delivery_provider: "gmail" },
      { subject: "Sneaky edit" },
    ]) {
      const { error } = await operator.db.from("email_drafts").update(patch).eq("id", draft.id);
      expect(error?.code, JSON.stringify(patch)).toBe("42501");
    }

    const job = await operator.db.from("automation_jobs").insert({
      workspace_id: ws,
      type: "email.send",
      payload: { draftId: draft.id },
      idempotency_key: `forged-${randomUUID()}`,
      created_by: operator.id,
    });
    expect(job.error?.code).toBe("42501");

    // Worker-only RPCs: permission denied, not just a missing-argument error.
    const calls = [
      operator.db.rpc("fail_email_send", {
        p_draft_id: draft.id,
        p_error: "x",
        p_outcome_unknown: false,
      }),
      operator.db.rpc("complete_email_send", {
        p_draft_id: draft.id,
        p_provider: "gmail",
        p_provider_message_id: "fake",
      }),
      operator.db.rpc("save_generated_draft", {
        p_workspace_id: ws,
        p_lead_id: lead.id,
        p_draft_id: draft.id,
        p_subject: "Hi",
        p_body: "Body",
        p_tone: "concise",
        p_validation_flags: [],
        p_prompt_version: "x",
        p_model: "x",
        p_is_simulated: false,
      }),
    ];
    for (const { error } of await Promise.all(calls)) expect(error?.code).toBe("42501");
  });
});

describe("email settings", () => {
  it("only admins change the offering the drafts may draw on", async () => {
    const { data: asOperator } = await operator.db
      .from("workspace_settings")
      .update({ offering: "We guarantee 10x pipeline." })
      .eq("workspace_id", ws)
      .select("workspace_id");
    expect(asOperator).toEqual([]);
    const { data: asOwner, error } = await owner.db
      .from("workspace_settings")
      .update({ default_tone: "consultative" })
      .eq("workspace_id", ws)
      .select("offering");
    expect(error).toBeNull();
    expect(asOwner?.[0]?.offering).toContain("lead-response service");
  });
});

describe("draft generation", () => {
  it("creates a pending draft with names filled in, usage, execution and a notification", async () => {
    const lead = await newLead();
    const draft = await generate(lead.id);
    expect(draft).toMatchObject({
      status: "pending_approval",
      version: 1,
      tone: "consultative",
      is_simulated: true,
      prompt_version: "email/v1",
    });
    expect(draft.body).toContain("Hi Dana,");
    // The worker recomputes this in code: it must match public.email_content_hash.
    expect(draft.content_hash).toBe(contentHash(draft.subject, draft.body));
    expect(draft.body).toContain("Sam Ortiz");
    expect(draft.body).not.toMatch(/\{\{|\}\}/);
    expect(draft.validation_flags).toEqual([]);

    const { data: usage } = await admin
      .from("ai_usage_events")
      .select("request_type, is_simulated, estimated_cost_usd")
      .eq("lead_id", lead.id);
    expect(usage).toEqual([
      { request_type: "email_draft", is_simulated: true, estimated_cost_usd: 0 },
    ]);

    const { data: exec } = await admin
      .from("workflow_executions")
      .select("status, execution_events(step_key, status)")
      .eq("lead_id", lead.id)
      .eq("workflow_key", "email_generation")
      .single();
    expect(exec!.status).toBe("succeeded");
    expect(exec!.execution_events.map((e) => e.step_key).sort()).toEqual(
      ["generate_draft", "load_context", "save_draft", "validate_draft"].sort(),
    );

    const { data: notes } = await admin
      .from("notifications")
      .select("title, link")
      .eq("user_id", operator.id)
      .eq("link", `/app/email?draft=${draft.id}`);
    expect(notes).toEqual([
      { title: "Email draft ready for approval", link: `/app/email?draft=${draft.id}` },
    ]);
  });

  it("regenerating an approved draft makes a new version and revokes the approval", async () => {
    const lead = await newLead();
    const v1 = await generate(lead.id);
    await approve(v1);
    const v2 = await generate(lead.id, v1.id, "concise");
    expect(v2).toMatchObject({
      id: v1.id,
      version: 2,
      tone: "concise",
      status: "pending_approval",
    });
    const { data: decisions } = await admin
      .from("email_approvals")
      .select("decision")
      .eq("draft_id", v1.id)
      .order("created_at");
    expect(decisions?.map((d) => d.decision)).toEqual(["approved", "revoked"]);
    // The old approval does not carry over to the regenerated text.
    expect((await requestSend(v2)).error?.code).toBe("55000");
  });
});

describe("sending requires the exact approved version", () => {
  it("refuses an unapproved draft", async () => {
    const lead = await newLead();
    const draft = await generate(lead.id);
    expect((await requestSend(draft)).error?.code).toBe("55000");
  });

  it("viewers cannot approve or send", async () => {
    const lead = await newLead();
    const draft = await generate(lead.id);
    const a = await viewer.db.rpc("approve_email_draft", {
      p_draft_id: draft.id,
      p_version: 1,
      p_content_hash: draft.content_hash,
    });
    expect(a.error?.code).toBe("42501");
    await approve(draft);
    const s = await viewer.db.rpc("request_email_send", {
      p_draft_id: draft.id,
      p_version: 1,
      p_content_hash: draft.content_hash,
    });
    expect(s.error?.code).toBe("42501");
  });

  it("an approved draft is sent once, moves the lead to contacted and is labeled simulated", async () => {
    const lead = await newLead();
    const draft = await generate(lead.id);
    await approve(draft);
    const { data: jobId, error } = await requestSend(draft);
    expect(error).toBeNull();
    // A second click while sending is refused: one email per approval.
    expect((await requestSend(draft)).error?.code).toBe("55000");

    expect(await runJob(jobId!, { emailSender: simulatedEmailSender })).toBe("succeeded");
    expect(await draftStatus(draft.id)).toMatchObject({
      status: "sent",
      delivery_provider: "simulated",
    });
    const { data: leadRow } = await admin
      .from("leads")
      .select("pipeline_stage")
      .eq("id", lead.id)
      .single();
    expect(leadRow!.pipeline_stage).toBe("contacted");
    expect((await requestSend(draft)).error?.code).toBe("55000");
  });

  it("an edit after approval blocks sending until it is approved again", async () => {
    const lead = await newLead();
    const draft = await generate(lead.id);
    await approve(draft);
    const { data: edited } = await operator.db.rpc("edit_email_draft", {
      p_draft_id: draft.id,
      p_expected_version: 1,
      p_subject: draft.subject,
      p_body: `${draft.body}\n\nP.S. One more thing.`,
    });
    expect((await requestSend(edited!)).error?.code).toBe("55000");
    // Replaying the old version/hash fails too.
    expect((await requestSend(draft)).error?.code).toBe("55000");
  });

  it("a changed recipient invalidates the approval", async () => {
    const lead = await newLead();
    const draft = await generate(lead.id);
    await approve(draft);
    await operator.db.from("leads").update({ email: "someone-else@example.com" }).eq("id", lead.id);
    const { error } = await requestSend(draft);
    expect(error?.code).toBe("55000");
    expect(error?.message).toMatch(/recipient changed/);
  });

  it("the worker re-checks the binding and sends nothing if the content changed", async () => {
    const lead = await newLead();
    const draft = await generate(lead.id);
    await approve(draft);
    const { data: jobId } = await requestSend(draft);
    // Simulate a write that slipped in between request and send.
    await admin.from("email_drafts").update({ body: "Tampered body" }).eq("id", draft.id);
    const sender = spySender();
    expect(await runJob(jobId!, { emailSender: sender })).toBe("failed");
    expect(sender.send).not.toHaveBeenCalled();
    expect((await draftStatus(draft.id)).status).toBe("failed");
  });
});

describe("delivery failures are never retried automatically", () => {
  async function approvedSend() {
    const lead = await newLead();
    const draft = await generate(lead.id);
    await approve(draft);
    const { data: jobId } = await requestSend(draft);
    return { draft, jobId: jobId! };
  }

  it("an ambiguous failure parks the draft as delivery_unknown and the job as needs_review", async () => {
    const { draft, jobId } = await approvedSend();
    const sender = spySender(() =>
      Promise.reject(new EmailSendError("Gmail returned HTTP 503", true)),
    );
    expect(await runJob(jobId, { emailSender: sender })).toBe("needs_review");
    expect(sender.send).toHaveBeenCalledTimes(1);
    expect((await draftStatus(draft.id)).status).toBe("delivery_unknown");

    const { data: job } = await admin
      .from("automation_jobs")
      .select("status, attempts, next_run_at")
      .eq("id", jobId)
      .single();
    expect(job).toMatchObject({ status: "needs_review", attempts: 1 });
    // Neither the sweeper nor a re-run picks it up again.
    await runDueJobs(10, { emailSender: sender });
    expect(await runJob(jobId, { emailSender: sender })).toBeNull();
    expect(sender.send).toHaveBeenCalledTimes(1);
    // Nor can it be sent again until a person resolves it.
    expect((await requestSend(draft)).error?.code).toBe("55000");

    const { data: notes } = await admin
      .from("notifications")
      .select("title")
      .eq("user_id", operator.id)
      .eq("link", `/app/email?draft=${draft.id}`);
    expect(notes?.map((n) => n.title)).toContain("Email delivery needs confirmation");

    // A person checks the mailbox and confirms.
    const resolved = await operator.db.rpc("resolve_email_delivery", {
      p_draft_id: draft.id,
      p_delivered: true,
      p_note: "Found it in Sent",
    });
    expect(resolved.error).toBeNull();
    expect((await draftStatus(draft.id)).status).toBe("sent");
  });

  it("an unexpected error during the send is treated as unknown, not as failed", async () => {
    const { draft, jobId } = await approvedSend();
    const sender = spySender(() => Promise.reject(new Error("socket hang up")));
    expect(await runJob(jobId, { emailSender: sender })).toBe("needs_review");
    expect((await draftStatus(draft.id)).status).toBe("delivery_unknown");
    const notSent = await operator.db.rpc("resolve_email_delivery", {
      p_draft_id: draft.id,
      p_delivered: false,
    });
    expect(notSent.error).toBeNull();
    expect((await draftStatus(draft.id)).status).toBe("failed");
  });

  it("a definite failure marks the draft failed; a person may send it again", async () => {
    const { draft, jobId } = await approvedSend();
    const sender = spySender(() =>
      Promise.reject(new EmailSendError("Gmail rejected the send (HTTP 400).", false)),
    );
    expect(await runJob(jobId, { emailSender: sender })).toBe("failed");
    expect(await draftStatus(draft.id)).toMatchObject({
      status: "failed",
      last_error: "Gmail rejected the send (HTTP 400).",
    });
    const retry = await requestSend(draft);
    expect(retry.error).toBeNull();
    expect(await runJob(retry.data!, { emailSender: simulatedEmailSender })).toBe("succeeded");
    expect((await draftStatus(draft.id)).status).toBe("sent");
  });

  it("a send whose worker died is never requeued", async () => {
    const { draft, jobId } = await approvedSend();
    await admin
      .from("automation_jobs")
      .update({
        status: "running",
        attempts: 1,
        locked_by: "dead-worker",
        locked_at: new Date(Date.now() - 3_600_000).toISOString(),
      })
      .eq("id", jobId);
    await admin.rpc("release_stale_jobs", { p_older_than_seconds: 600 });
    const { data: job } = await admin
      .from("automation_jobs")
      .select("status")
      .eq("id", jobId)
      .single();
    expect(job!.status).toBe("needs_review");
    expect((await draftStatus(draft.id)).status).toBe("delivery_unknown");
  });
});

describe("demo workspaces", () => {
  it("clones the offering and keeps sample sends labeled simulated", async () => {
    const visitor = await createAnonymousUser();
    const { data: demoWs } = await visitor.db.rpc("clone_demo_workspace", { p_ttl_hours: 1 });
    const { data: settings } = await admin
      .from("workspace_settings")
      .select("offering")
      .eq("workspace_id", demoWs!)
      .single();
    expect(settings!.offering).not.toBe("");
    const { data: sent } = await admin
      .from("email_drafts")
      .select("delivery_provider")
      .eq("workspace_id", demoWs!)
      .eq("status", "sent");
    expect(sent!.length).toBeGreaterThan(0);
    expect(new Set(sent!.map((d) => d.delivery_provider))).toEqual(new Set(["simulated"]));
  });
});
