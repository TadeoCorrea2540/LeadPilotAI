import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CalendarError,
  eventIdFor,
  type CalendarAdapter,
  type CalendarEventInput,
} from "@/lib/integrations/calendar/types";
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
 * M15: scheduling (workflow E). A slot is held by the exclusion constraint the
 * moment a person confirms it; the event is created once by the worker and an
 * unclear result is never retried — a person resolves it.
 */

afterAll(cleanup);

let owner: TestUser, operator: TestUser, viewer: TestUser, stranger: TestUser;
let ws: string;

beforeAll(async () => {
  owner = await createUser("cal-owner");
  operator = await createUser("cal-operator");
  viewer = await createUser("cal-viewer");
  stranger = await createUser("cal-stranger");
  ws = await createWorkspaceFor(owner, "Calendar");
  await createWorkspaceFor(stranger, "Calendar other");
  await addMember(ws, operator, "sales_operator");
  await addMember(ws, viewer, "viewer");
});

const uniq = () => randomUUID().slice(0, 8);

async function newLead() {
  const { data, error } = await operator.db
    .from("leads")
    .insert({
      workspace_id: ws,
      full_name: "Dana Reyes",
      email: `dana-${uniq()}@example.com`,
      source: "manual",
      created_by: operator.id,
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

/** Each test books its own day far ahead so slots never collide across tests. */
let dayOffset = 30;
function slot(hour = 15, minutes = 30) {
  const day = new Date(Date.now() + dayOffset++ * 86_400_000);
  day.setUTCHours(hour, 0, 0, 0);
  return { start: day, end: new Date(day.getTime() + minutes * 60_000) };
}

function request(
  leadId: string,
  s: { start: Date; end: Date },
  user: TestUser = operator,
  key = uniq(),
) {
  return user.db.rpc("request_appointment", {
    p_lead_id: leadId,
    p_title: "Intro call",
    p_starts_at: s.start.toISOString(),
    p_ends_at: s.end.toISOString(),
    p_timezone: "America/New_York",
    p_notes: "",
    p_idempotency_key: `meeting:${key}`,
  });
}

type Booked = { appointment_id: string; job_id: string | null; reused: boolean };

async function book(leadId: string, s = slot()) {
  const { data, error } = await request(leadId, s);
  if (error) throw error;
  return data as Booked;
}

const appointment = async (id: string) =>
  (await admin.from("appointments").select("*").eq("id", id).single()).data!;
const job = async (id: string) =>
  (await admin.from("automation_jobs").select("*").eq("id", id).single()).data!;

/** A live-looking calendar that records calls; behavior per method can be overridden. */
function stubCalendar(overrides: Partial<CalendarAdapter> = {}) {
  const created: CalendarEventInput[] = [];
  const moved: string[] = [];
  const cancelled: string[] = [];
  const calendar: CalendarAdapter = {
    name: "google_calendar",
    simulated: false,
    async freeBusy() {
      return [];
    },
    async createEvent(input) {
      created.push(input);
      return { eventId: input.eventId, htmlLink: "https://calendar.example/event" };
    },
    async moveEvent(id) {
      moved.push(id);
    },
    async cancelEvent(id) {
      cancelled.push(id);
    },
    ...overrides,
  };
  return { calendar, created, moved, cancelled };
}

describe("requesting a meeting", () => {
  it("holds the slot and queues one calendar.create job that never retries", async () => {
    const leadId = await newLead();
    const s = slot();
    const first = await request(leadId, s, operator, "same-click");
    expect(first.error).toBeNull();
    const again = await request(leadId, s, operator, "same-click");
    expect(again.data).toMatchObject({
      appointment_id: (first.data as Booked).appointment_id,
      reused: true,
    });

    const appt = await appointment((first.data as Booked).appointment_id);
    expect(appt).toMatchObject({
      status: "proposed",
      created_by: operator.id,
      timezone: "America/New_York",
    });
    const queued = await job((first.data as Booked).job_id!);
    expect(queued).toMatchObject({
      type: "calendar.create",
      status: "queued",
      max_attempts: 1,
      payload: { appointmentId: appt.id },
    });
  });

  it("rejects concurrent double booking: exactly one request wins the slot", async () => {
    const [a, b, c] = await Promise.all([newLead(), newLead(), newLead()]);
    const s = slot();
    const overlapping = {
      start: new Date(s.start.getTime() + 15 * 60_000),
      end: new Date(s.end.getTime() + 15 * 60_000),
    };
    const results = await Promise.all([request(a, s), request(b, s), request(c, overlapping)]);
    expect(results.filter((r) => r.error === null)).toHaveLength(1);
    expect(results.filter((r) => r.error?.code === "23P01")).toHaveLength(2);

    // Back-to-back is fine.
    const latest = Math.max(s.end.getTime(), overlapping.end.getTime());
    const next = { start: new Date(latest), end: new Date(latest + 30 * 60_000) };
    expect((await request(a, next)).error).toBeNull();
  });

  it("needs sales_operator in the lead's workspace, a live lead and a future time", async () => {
    const leadId = await newLead();
    expect((await request(leadId, slot(), viewer)).error?.code).toBe("42501");
    expect((await request(leadId, slot(), stranger)).error?.code).toBe("42501");
    expect((await request(randomUUID(), slot())).error?.code).toBe("P0002");
    const past = { start: new Date(Date.now() - 3_600_000), end: new Date(Date.now() - 1_800_000) };
    expect((await request(leadId, past)).error?.code).toBe("22023");
    await operator.db
      .from("leads")
      .update({ archived_at: new Date().toISOString() })
      .eq("id", leadId);
    expect((await request(leadId, slot())).error?.code).toBe("55000");
  });

  it("keeps appointments server-managed", async () => {
    const leadId = await newLead();
    const s = slot();
    const insert = await owner.db.from("appointments").insert({
      workspace_id: ws,
      lead_id: leadId,
      title: "Forged",
      starts_at: s.start.toISOString(),
      ends_at: s.end.toISOString(),
      timezone: "UTC",
      status: "confirmed",
      idempotency_key: `forged:${uniq()}`,
    });
    expect(insert.error?.code).toBe("42501");
    const { appointment_id } = await book(leadId);
    const update = await owner.db
      .from("appointments")
      .update({ status: "confirmed" })
      .eq("id", appointment_id);
    expect(update.error?.code).toBe("42501");
    const record = await owner.db.rpc("record_appointment_result", {
      p_appointment_id: appointment_id,
      p_outcome: "confirmed",
    });
    expect(record.error?.code).toBe("42501");
    // Members can still read them.
    const { data } = await viewer.db.from("appointments").select("id").eq("id", appointment_id);
    expect(data).toHaveLength(1);
  });
});

describe("calendar.create job", () => {
  it("simulates in a workspace without Google Calendar, labeled as simulated", async () => {
    const leadId = await newLead();
    const booked = await book(leadId);
    expect(await runJob(booked.job_id!)).toBe("succeeded");

    const appt = await appointment(booked.appointment_id);
    expect(appt).toMatchObject({
      status: "confirmed",
      provider: "simulated",
      provider_event_id: eventIdFor(appt.id),
      last_error: null,
    });
    const { data: lead } = await admin
      .from("leads")
      .select("pipeline_stage")
      .eq("id", leadId)
      .single();
    expect(lead?.pipeline_stage).toBe("meeting_scheduled");

    const { data: run } = await admin
      .from("workflow_executions")
      .select("workflow_key, status, is_simulated, execution_events(step_key, status)")
      .eq("job_id", booked.job_id!)
      .order("sequence", { referencedTable: "execution_events" })
      .single();
    expect(run).toMatchObject({
      workflow_key: "appointment_scheduling",
      status: "succeeded",
      is_simulated: true,
    });
    expect(run!.execution_events.map((e) => [e.step_key, e.status])).toEqual([
      ["check_availability", "succeeded"],
      ["create_event", "succeeded"],
      ["update_pipeline", "succeeded"],
    ]);
  });

  it("creates the event once with our id, then confirms", async () => {
    const leadId = await newLead();
    const booked = await book(leadId);
    const stub = stubCalendar();
    expect(await runJob(booked.job_id!, { calendar: stub.calendar })).toBe("succeeded");
    expect(stub.created).toHaveLength(1);
    expect(stub.created[0]).toMatchObject({
      eventId: eventIdFor(booked.appointment_id),
      title: "Intro call",
      timeZone: "America/New_York",
      attendeeEmail: null, // example.com is not on the allow-list
    });
    expect(await appointment(booked.appointment_id)).toMatchObject({
      status: "confirmed",
      provider: "google_calendar",
      meeting_url: "https://calendar.example/event",
    });
  });

  it("an ambiguous create goes to a person: needs_review, no retry, slot still held", async () => {
    const leadId = await newLead();
    const s = slot();
    const booked = await book(leadId, s);
    const stub = stubCalendar({
      async createEvent() {
        throw new CalendarError(
          "unknown_outcome",
          "Google Calendar returned HTTP 503; the event may or may not exist.",
        );
      },
    });
    expect(await runJob(booked.job_id!, { calendar: stub.calendar })).toBe("needs_review");

    const j = await job(booked.job_id!);
    expect(j).toMatchObject({ status: "needs_review", attempts: 1 });
    expect(await runJob(booked.job_id!, { calendar: stub.calendar })).toBeNull();
    const appt = await appointment(booked.appointment_id);
    expect(appt.status).toBe("needs_review");
    expect(appt.last_error).toContain("may or may not exist");
    expect((await request(await newLead(), s)).error?.code).toBe("23P01");

    const { data: run } = await admin
      .from("workflow_executions")
      .select("status")
      .eq("job_id", booked.job_id!)
      .single();
    expect(run?.status).toBe("needs_review");
  });

  it("a booking cut off mid-create (stale lock) goes to a person, not back to the queue", async () => {
    const booked = await book(await newLead());
    await admin
      .from("automation_jobs")
      .update({
        status: "running",
        attempts: 1,
        locked_by: "crashed-worker",
        locked_at: new Date(Date.now() - 3_600_000).toISOString(),
      })
      .eq("id", booked.job_id!);
    const { error } = await admin.rpc("release_stale_jobs", { p_older_than_seconds: 600 });
    expect(error).toBeNull();
    expect(await job(booked.job_id!)).toMatchObject({ status: "needs_review" });
    const appt = await appointment(booked.appointment_id);
    expect(appt.status).toBe("needs_review");
    expect(appt.last_error).toContain("interrupted");
  });

  it("a person resolves an unclear booking either way", async () => {
    const unclear = stubCalendar({
      async createEvent() {
        throw new CalendarError("unknown_outcome", "unclear");
      },
    });
    const created = await book(await newLead());
    const notCreated = await book(await newLead());
    await runJob(created.job_id!, { calendar: unclear.calendar });
    await runJob(notCreated.job_id!, { calendar: unclear.calendar });

    const resolve = (id: string, yes: boolean, user: TestUser = operator) =>
      user.db.rpc("resolve_appointment", { p_appointment_id: id, p_created: yes, p_note: "" });
    expect((await resolve(created.appointment_id, true, viewer)).error?.code).toBe("42501");
    expect((await resolve(created.appointment_id, true)).error).toBeNull();
    expect((await resolve(notCreated.appointment_id, false)).error).toBeNull();
    expect((await appointment(created.appointment_id)).status).toBe("confirmed");
    expect((await appointment(notCreated.appointment_id)).status).toBe("failed");
    expect((await resolve(created.appointment_id, false)).error?.code).toBe("55000");

    const { data: audit } = await admin
      .from("audit_logs")
      .select("action, actor_id")
      .eq("entity_id", created.appointment_id)
      .eq("action", "appointment.resolve");
    expect(audit).toEqual([{ action: "appointment.resolve", actor_id: operator.id }]);
  });

  it("a slot busy on the calendar is not booked, and is freed", async () => {
    const leadId = await newLead();
    const s = slot();
    const booked = await book(leadId, s);
    const stub = stubCalendar({
      async freeBusy() {
        return [s];
      },
    });
    expect(await runJob(booked.job_id!, { calendar: stub.calendar })).toBe("failed");
    expect(stub.created).toHaveLength(0);
    const appt = await appointment(booked.appointment_id);
    expect(appt.status).toBe("failed");
    expect(appt.last_error).toContain("already has an event");
    expect((await request(await newLead(), s)).error).toBeNull();
  });

  it("a definite refusal fails without retrying and frees the slot", async () => {
    const booked = await book(await newLead());
    const stub = stubCalendar({
      async createEvent() {
        throw new CalendarError(
          "unavailable",
          "Google Calendar could not create the event right now (HTTP 503).",
        );
      },
    });
    // Even a transient-looking error on create is not retried.
    expect(await runJob(booked.job_id!, { calendar: stub.calendar })).toBe("failed");
    expect(await job(booked.job_id!)).toMatchObject({ status: "failed", attempts: 1 });
    expect((await appointment(booked.appointment_id)).status).toBe("failed");
  });
});

describe("rescheduling and cancelling", () => {
  async function confirmed() {
    const booked = await book(await newLead());
    await runJob(booked.job_id!, { calendar: stubCalendar().calendar });
    return booked.appointment_id;
  }

  it("moves a booked meeting and its event", async () => {
    const id = await confirmed();
    const to = slot(17, 45);
    const { data, error } = await operator.db.rpc("reschedule_appointment", {
      p_appointment_id: id,
      p_starts_at: to.start.toISOString(),
      p_ends_at: to.end.toISOString(),
      p_timezone: "America/New_York",
      p_request_key: uniq(),
    });
    expect(error).toBeNull();
    const appt = await appointment(id);
    expect(appt.status).toBe("rescheduled");
    expect(new Date(appt.starts_at).toISOString()).toBe(to.start.toISOString());

    const stub = stubCalendar();
    expect(await runJob((data as Booked).job_id!, { calendar: stub.calendar })).toBe("succeeded");
    expect(stub.moved).toEqual([eventIdFor(id)]);
  });

  it("only booked meetings can move, and not onto a taken slot", async () => {
    const pending = await book(await newLead());
    const s = slot();
    const move = (id: string, to: { start: Date; end: Date }) =>
      operator.db.rpc("reschedule_appointment", {
        p_appointment_id: id,
        p_starts_at: to.start.toISOString(),
        p_ends_at: to.end.toISOString(),
        p_timezone: "UTC",
        p_request_key: uniq(),
      });
    expect((await move(pending.appointment_id, s)).error?.code).toBe("55000");

    const id = await confirmed();
    await book(await newLead(), s);
    expect((await move(id, s)).error?.code).toBe("23P01");
    expect((await appointment(id)).status).toBe("confirmed");
  });

  it("a failed move keeps the meeting and says the calendar wasn't updated", async () => {
    const id = await confirmed();
    const to = slot();
    const { data } = await operator.db.rpc("reschedule_appointment", {
      p_appointment_id: id,
      p_starts_at: to.start.toISOString(),
      p_ends_at: to.end.toISOString(),
      p_timezone: "UTC",
      p_request_key: uniq(),
    });
    const stub = stubCalendar({
      async moveEvent() {
        throw new CalendarError(
          "not_found",
          "Google Calendar couldn't find it while trying to move the event (HTTP 404).",
        );
      },
    });
    expect(await runJob((data as Booked).job_id!, { calendar: stub.calendar })).toBe("failed");
    const appt = await appointment(id);
    expect(appt.status).toBe("rescheduled");
    expect(appt.last_error).toMatch(/^Calendar not updated/);
  });

  it("cancels, removes the event and frees the slot", async () => {
    const id = await confirmed();
    const appt = await appointment(id);
    expect(
      (await viewer.db.rpc("cancel_appointment", { p_appointment_id: id, p_reason: "" })).error
        ?.code,
    ).toBe("42501");
    const { data, error } = await operator.db.rpc("cancel_appointment", {
      p_appointment_id: id,
      p_reason: "Lead asked to postpone",
    });
    expect(error).toBeNull();
    expect(await appointment(id)).toMatchObject({
      status: "cancelled",
      cancel_reason: "Lead asked to postpone",
    });
    const stub = stubCalendar();
    expect(await runJob((data as Booked).job_id!, { calendar: stub.calendar })).toBe("succeeded");
    expect(stub.cancelled).toEqual([eventIdFor(id)]);

    const again = await operator.db.rpc("cancel_appointment", {
      p_appointment_id: id,
      p_reason: "",
    });
    expect(again.data).toMatchObject({ reused: true });
    const rebook = await request(await newLead(), {
      start: new Date(appt.starts_at),
      end: new Date(appt.ends_at),
    });
    expect(rebook.error).toBeNull();
  });
});
