import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Ctx } from "@/lib/auth/session";
import { AppError, type DbErrorKind } from "@/lib/db/errors";
import { parseActivityFilter } from "@/lib/activity/filters";
import { leadInputSchema } from "@/lib/validation/lead";
import { exportActivity, listActivity } from "@/services/activity/activity";
import {
  getDashboardActivity,
  getDashboardAnalytics,
  resolvePeriod,
} from "@/services/analytics/dashboard";
import {
  getAvailability,
  listAppointments,
  listLeadAppointments,
  requestMeeting,
} from "@/services/calendar/scheduling";
import {
  approveDraft,
  editDraft,
  getDraftDetail,
  listDrafts,
  requestDraft,
  sendDraft,
} from "@/services/email/drafts";
import { getLeadDetail } from "@/services/leads/detail";
import {
  addLeadNote,
  createLead,
  listLeads,
  searchLeads,
  setLeadsArchived,
  updateLead,
} from "@/services/leads/leads";
import {
  listNotifications,
  markAllNotificationsRead,
} from "@/services/notifications/notifications";
import { getPipelineBoard, moveLeadStage } from "@/services/pipeline/pipeline";
import { requestQualification } from "@/services/qualification/qualification";
import { listRecoveryQueue, retryJob } from "@/services/recovery/queue";
import { getWorkflowDetail, getWorkflowOverview } from "@/services/workflows/workflows";
import { listMembers, renameWorkspace } from "@/services/workspace/workspaces";
import {
  addMember,
  admin,
  cleanup,
  createUser,
  createWorkspaceFor,
  ctxFor,
  seedWorkspace,
  type TestUser,
} from "./helpers";

/**
 * Services as the app calls them: a signed-in person's client plus the active
 * workspace. RLS alone does not separate two workspaces of the same person, so
 * `both` belongs to A and B and every read must still stay in the active one.
 */

afterAll(cleanup);

type Seed = Awaited<ReturnType<typeof seedWorkspace>>;
let both: TestUser, viewer: TestUser;
let wsA: string, wsB: string;
let a: Seed, b: Seed;
let ctxA: Ctx, ctxB: Ctx, viewerCtx: Ctx;

const kindOf = async (run: Promise<unknown>): Promise<DbErrorKind | "none"> => {
  try {
    await run;
    return "none";
  } catch (error) {
    if (error instanceof AppError) return error.kind;
    throw error;
  }
};

const input = (over: Record<string, unknown> = {}) =>
  leadInputSchema.parse({
    fullName: "  Dana   Okafor ",
    email: ` Dana.${randomUUID().slice(0, 8)}@Example.com `,
    ...over,
  });

const failedJob = async (workspaceId: string, leadId: string) => {
  const { data, error } = await admin
    .from("automation_jobs")
    .insert({
      workspace_id: workspaceId,
      type: "crm.sync",
      status: "dead",
      attempts: 3,
      lead_id: leadId,
      payload: { leadId, trigger: "manual" },
      idempotency_key: `services:${randomUUID()}`,
      last_error: "HubSpot could not be reached.",
      finished_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
};

beforeAll(async () => {
  [both, viewer] = await Promise.all([createUser("both"), createUser("viewer")]);
  wsA = await createWorkspaceFor(both, "Services A");
  wsB = await createWorkspaceFor(both, "Services B");
  await addMember(wsA, viewer, "viewer");
  [a, b] = await Promise.all([seedWorkspace(wsA), seedWorkspace(wsB)]);
  ctxA = ctxFor(both, wsA, "owner");
  ctxB = ctxFor(both, wsB, "owner");
  viewerCtx = ctxFor(viewer, wsA, "viewer");
  const { error } = await admin.from("notifications").insert(
    [wsA, wsB].map((workspace_id) => ({
      workspace_id,
      user_id: both.id,
      type: "test",
      title: `For ${workspace_id}`,
    })),
  );
  if (error) throw error;
});

describe("the active workspace is the only one read", () => {
  it("the person can really see both (RLS does not separate them)", async () => {
    const { data } = await both.db.from("leads").select("id").in("id", [a.lead.id, b.lead.id]);
    expect(data).toHaveLength(2);
  });

  it("lists: leads, search, pipeline, drafts, meetings", async () => {
    expect((await listLeads(ctxA)).map((l) => l.id)).toEqual([a.lead.id]);
    expect((await searchLeads(ctxA, "Test Lead")).map((l) => l.id)).toEqual([a.lead.id]);
    expect((await getPipelineBoard(ctxA)).leads.map((l) => l.id)).toEqual([a.lead.id]);

    const drafts = await listDrafts(ctxA, "pending");
    expect(drafts.items.map((d) => d.id)).toEqual([a.draft.id]);
    expect(drafts.counts.pending).toBe(1);

    const range = {
      from: new Date().toISOString().slice(0, 10),
      to: new Date(Date.now() + 400 * 86_400_000).toISOString().slice(0, 10),
      timeZone: "UTC",
    };
    expect((await listAppointments(ctxA, range)).map((m) => m.leadId)).toEqual([a.lead.id]);
    expect(await listLeadAppointments(ctxA, b.lead.id)).toEqual([]);
  });

  it("lists: workflow runs, activity, recovery queue, notifications, members", async () => {
    const jobA = await failedJob(wsA, a.lead.id);
    await failedJob(wsB, b.lead.id);
    expect((await listRecoveryQueue(ctxA)).map((j) => j.id)).toEqual([jobA]);

    const detail = await getWorkflowDetail(ctxA, "crm_sync", null);
    expect(detail.runs.map((r) => r.id)).toEqual([a.execution.id]);
    const overview = await getWorkflowOverview(ctxA);
    expect(overview.find((o) => o.workflow.key === "crm_sync")!.summary.runs).toBe(1);

    const filter = parseActivityFilter({});
    const ids = (await listActivity(ctxA, filter)).items.map((i) => i.id).join(" ");
    expect(ids).toContain(a.execution.id);
    expect(ids).not.toContain(b.execution.id);
    expect((await exportActivity(ctxA, filter)).csv).not.toContain(b.execution.id);

    const inbox = await listNotifications(ctxA);
    expect(inbox.items.map((n) => n.title)).toEqual([`For ${wsA}`]);
    await markAllNotificationsRead(ctxA);
    expect((await listNotifications(ctxA)).unread).toBe(0);
    expect((await listNotifications(ctxB)).unread).toBe(1);

    expect((await listMembers(ctxB)).map((m) => m.userId)).toEqual([both.id]);
  });

  it("dashboard numbers count one workspace", async () => {
    const { period } = await resolvePeriod(ctxA, { range: "30" });
    const analytics = await getDashboardAnalytics(ctxA, period);
    expect(analytics.split.total).toBe(1);
    expect(JSON.stringify(await getDashboardActivity(ctxA))).not.toContain(b.lead.id);
  });

  it("a record of the other workspace is not found, whatever its URL", async () => {
    expect(await kindOf(getLeadDetail(ctxA, b.lead.id))).toBe("not_found");
    expect(await kindOf(getLeadDetail(ctxA, "not-an-id"))).toBe("not_found");
    expect(await kindOf(getDraftDetail(ctxA, b.draft.id))).toBe("not_found");
    expect((await getWorkflowDetail(ctxA, "crm_sync", b.execution.id)).selected).toBeNull();
    expect((await getLeadDetail(ctxA, a.lead.id)).id).toBe(a.lead.id);
  });

  it("writes cannot reach the other workspace either", async () => {
    expect(await kindOf(updateLead(ctxA, b.lead.id, input()))).toBe("not_found");
    expect(await setLeadsArchived(ctxA, [b.lead.id], true)).toBe(0);
    expect(await kindOf(requestQualification(ctxA, b.lead.id, randomUUID()))).toBe("not_found");
    expect(
      await kindOf(requestDraft(ctxA, { leadId: b.lead.id, tone: "professional" }, randomUUID())),
    ).toBe("not_found");
    expect(await kindOf(addLeadNote(ctxA, b.lead.id, "Cross-workspace note"))).not.toBe("none");
    const { data } = await admin
      .from("leads")
      .select("archived_at, email")
      .eq("id", b.lead.id)
      .single();
    expect(data).toEqual({ archived_at: null, email: b.lead.email });
  });
});

describe("leads are stored normalized and never twice", () => {
  it("creates once: the same email in another spelling is the same lead", async () => {
    const lead = input({ companyName: "Okafor Labs", website: "okafor-labs.example" });
    const first = await createLead(ctxA, lead);
    expect(first.kind).toBe("created");
    const again = await createLead(ctxA, input({ email: lead.email.toUpperCase() }));
    expect(again).toEqual({ kind: "duplicate", leadId: first.leadId });

    const { data } = await admin
      .from("leads")
      .select("full_name, email, workspace_id, created_by, qualification, pipeline_stage")
      .eq("id", first.leadId)
      .single();
    expect(data).toEqual({
      full_name: "Dana Okafor",
      email: lead.email,
      workspace_id: wsA,
      created_by: both.id,
      qualification: "unscored",
      pipeline_stage: "new",
    });
    const { data: audit } = await admin
      .from("audit_logs")
      .select("action, after")
      .eq("entity_id", first.leadId);
    expect(audit).toEqual([
      { action: "lead.create", after: { source: "manual", email_domain: "example.com" } },
    ]);
  });

  it("two submits at the same time create one lead", async () => {
    const lead = input();
    const results = await Promise.all([createLead(ctxA, lead), createLead(ctxA, lead)]);
    expect(results.map((r) => r.kind).sort()).toEqual(["created", "duplicate"]);
    expect(results[0].leadId).toBe(results[1].leadId);
  });

  it("the same person can be a lead in both workspaces", async () => {
    const lead = input();
    expect((await createLead(ctxA, lead)).kind).toBe("created");
    expect((await createLead(ctxB, lead)).kind).toBe("created");
  });

  it("an edit can't take another lead's email; archiving frees it", async () => {
    const [one, two] = [input(), input()];
    const first = await createLead(ctxA, one);
    const second = await createLead(ctxA, two);
    expect(await kindOf(updateLead(ctxA, second.leadId, { ...two, email: one.email }))).toBe(
      "duplicate",
    );
    expect(await setLeadsArchived(ctxA, [first.leadId], true)).toBe(1);
    await updateLead(ctxA, second.leadId, { ...two, email: one.email });
    expect(await kindOf(setLeadsArchived(ctxA, [first.leadId], false))).toBe("duplicate");
  });
});

describe("a viewer can look but not act", () => {
  it.each<[string, () => Promise<unknown>]>([
    ["create a lead", () => createLead(viewerCtx, input())],
    ["edit a lead", () => updateLead(viewerCtx, a.lead.id, input())],
    ["archive a lead", () => setLeadsArchived(viewerCtx, [a.lead.id], true)],
    ["add a note", () => addLeadNote(viewerCtx, a.lead.id, "Hi")],
    ["run AI", () => requestQualification(viewerCtx, a.lead.id, randomUUID())],
    [
      "move a lead",
      () => moveLeadStage(viewerCtx, { leadId: a.lead.id, to: "contacted", expected: "new" }),
    ],
    [
      "book a meeting",
      () =>
        requestMeeting(viewerCtx, {
          leadId: a.lead.id,
          title: "Call",
          start: "2030-01-07T10:00:00Z",
          durationMinutes: 30,
          requestId: randomUUID(),
        }),
    ],
    [
      "approve an email",
      () => approveDraft(viewerCtx, a.draft.id, { version: 1, contentHash: a.draft.content_hash! }),
    ],
    [
      "send an email",
      () => sendDraft(viewerCtx, a.draft.id, { version: 1, contentHash: a.draft.content_hash! }),
    ],
    ["retry a job", () => retryJob(viewerCtx, a.job.id)],
    ["rename the workspace", () => renameWorkspace(viewerCtx, "Mine now")],
  ])("cannot %s", async (_what, run) => {
    expect(await kindOf(run())).toBe("forbidden");
  });

  it("can read leads, but not the audit log", async () => {
    expect((await listLeads(viewerCtx)).length).toBeGreaterThan(0);
    const page = await listActivity(viewerCtx, parseActivityFilter({}));
    expect(page.items.every((i) => i.kind === "run")).toBe(true);
  });
});

describe("email approval through the service", () => {
  it("nothing is queued without an approval, and an edit takes it back", async () => {
    const draft = () => getDraftDetail(ctxA, a.draft.id);
    const sends = async () => {
      const { data } = await admin
        .from("automation_jobs")
        .select("id")
        .eq("workspace_id", wsA)
        .eq("type", "email.send");
      return data!.length;
    };
    const binding = async () => {
      const d = await draft();
      return { version: d.version, contentHash: d.contentHash };
    };

    expect(await kindOf(sendDraft(ctxA, a.draft.id, await binding()))).toBe("invalid_state");
    await approveDraft(ctxA, a.draft.id, await binding());
    const approved = await binding();
    const edited = await editDraft(ctxA, a.draft.id, {
      version: approved.version,
      subject: "A new subject",
      body: "Hello there, a new body.",
    });
    expect(edited.revokedApproval).toBe(true);
    // Neither the approved binding nor the new version may be sent.
    expect(await kindOf(sendDraft(ctxA, a.draft.id, approved))).not.toBe("none");
    expect(await kindOf(sendDraft(ctxA, a.draft.id, await binding()))).toBe("invalid_state");
    expect(await sends()).toBe(0);

    await approveDraft(ctxA, a.draft.id, await binding());
    await sendDraft(ctxA, a.draft.id, await binding());
    // A double click on Send does not queue a second one.
    expect(await kindOf(sendDraft(ctxA, a.draft.id, await binding()))).not.toBe("none");
    expect(await sends()).toBe(1);
  });
});

describe("appointment availability", () => {
  const date = "2030-01-07"; // a Monday
  const book = (ctx: Ctx, leadId: string, start: string) =>
    requestMeeting(ctx, {
      leadId,
      title: "Intro",
      start,
      durationMinutes: 30,
      requestId: randomUUID(),
    });

  it("a booked time is no longer offered and can't be booked twice", async () => {
    const before = await getAvailability(ctxA, { date, durationMinutes: 30 });
    const slot = before.slots[2]!;
    await book(ctxA, a.lead.id, slot.start);
    const after = await getAvailability(ctxA, { date, durationMinutes: 30 });
    expect(after.slots.map((s) => s.start)).not.toContain(slot.start);
    expect(after.slots.length).toBeLessThan(before.slots.length);
    expect(await kindOf(book(ctxA, a.lead.id, slot.start))).toBe("slot_taken");

    // Workspaces have separate calendars.
    const other = await getAvailability(ctxB, { date, durationMinutes: 30 });
    expect(other.slots.map((s) => s.start)).toContain(slot.start);
    expect(await kindOf(book(ctxB, b.lead.id, slot.start))).toBe("none");
  });

  it("rejects the past, odd durations and impossible dates", async () => {
    expect(await kindOf(book(ctxA, a.lead.id, "2020-01-06T10:00:00Z"))).toBe("invalid_input");
    expect(await kindOf(getAvailability(ctxA, { date, durationMinutes: 7 }))).toBe("invalid_input");
    expect(await kindOf(getAvailability(ctxA, { date: "2030-02-31", durationMinutes: 30 }))).toBe(
      "invalid_input",
    );
  });
});

describe("AI run limit message", () => {
  it("states the limit of this kind of workspace", async () => {
    const window = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000).toISOString();
    const { error } = await admin
      .from("rate_limit_buckets")
      .upsert({ key: `ai-runs:${wsB}`, window_start: window, count: 300 });
    expect(error).toBeNull();
    await expect(requestQualification(ctxB, b.lead.id, randomUUID())).rejects.toMatchObject({
      kind: "rate_limited",
      message: "This workspace reached its limit of 300 AI runs per hour. Try again later.",
    });
  });
});
