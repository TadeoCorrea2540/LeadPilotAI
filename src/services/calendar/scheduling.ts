import "server-only";
import { z } from "zod";
import type { Ctx } from "@/lib/auth/session";
import { DURATIONS, slotsForDay } from "@/lib/calendar/slots";
import { addDays, isDate, zonedInstant, type TimeRange } from "@/lib/calendar/time";
import { AppError, toAppError } from "@/lib/db/errors";
import {
  calendarFor,
  calendarModeFor,
  type CalendarMode,
} from "@/lib/integrations/calendar/registry";
import { CalendarError } from "@/lib/integrations/calendar/types";
import { logger } from "@/lib/logger";
import { recordId } from "@/lib/validation/ids";
import { workspaceTimeZone } from "@/services/analytics/dashboard";

/** Statuses that hold a slot (mirrors the exclusion constraint). */
export const BLOCKING_STATUSES = ["proposed", "confirmed", "rescheduled", "needs_review"] as const;

export type AppointmentStatus =
  "proposed" | "confirmed" | "rescheduled" | "cancelled" | "failed" | "needs_review";

export type Appointment = {
  id: string;
  leadId: string;
  leadName: string;
  title: string;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  status: AppointmentStatus;
  provider: "google_calendar" | "simulated";
  meetingUrl: string | null;
  notes: string | null;
  lastError: string | null;
  cancelReason: string | null;
  ended: boolean;
};

const SELECT =
  "id, lead_id, title, starts_at, ends_at, timezone, status, provider, meeting_url, notes, last_error, cancel_reason, leads(full_name)";

type Row = {
  id: string;
  lead_id: string;
  title: string;
  starts_at: string;
  ends_at: string;
  timezone: string;
  status: string;
  provider: string;
  meeting_url: string | null;
  notes: string | null;
  last_error: string | null;
  cancel_reason: string | null;
  leads: { full_name: string } | null;
};

const toAppointment = (r: Row): Appointment => ({
  id: r.id,
  leadId: r.lead_id,
  leadName: r.leads?.full_name ?? "Unknown lead",
  title: r.title,
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  timeZone: r.timezone,
  status: r.status as AppointmentStatus,
  provider: r.provider as Appointment["provider"],
  meetingUrl: r.meeting_url,
  notes: r.notes,
  lastError: r.last_error,
  cancelReason: r.cancel_reason,
  ended: Date.parse(r.ends_at) < Date.now(),
});

/** Appointments starting between two dates (inclusive) in the workspace zone. */
export async function listAppointments(
  ctx: Ctx,
  range: { from: string; to: string; timeZone: string; includeInactive?: boolean },
): Promise<Appointment[]> {
  let query = ctx.supabase
    .from("appointments")
    .select(SELECT)
    .eq("workspace_id", ctx.workspace.id)
    .gte("starts_at", zonedInstant(range.from, 0, range.timeZone).toISOString())
    .lt("starts_at", zonedInstant(addDays(range.to, 1), 0, range.timeZone).toISOString())
    .order("starts_at")
    .limit(500);
  if (!range.includeInactive) query = query.in("status", [...BLOCKING_STATUSES]);
  const { data, error } = await query;
  if (error) throw toAppError(error);
  return (data as Row[]).map(toAppointment);
}

export async function listLeadAppointments(ctx: Ctx, leadId: string): Promise<Appointment[]> {
  const { data, error } = await ctx.supabase
    .from("appointments")
    .select(SELECT)
    .eq("workspace_id", ctx.workspace.id)
    .eq("lead_id", leadId)
    .order("starts_at", { ascending: false })
    .limit(20);
  if (error) throw toAppError(error);
  return (data as Row[]).map(toAppointment);
}

export type CalendarInfo = { timeZone: string; mode: CalendarMode };

export async function calendarInfo(ctx: Ctx): Promise<CalendarInfo> {
  return { timeZone: await workspaceTimeZone(ctx), mode: calendarModeFor({ isDemo: ctx.isDemo }) };
}

export type Availability = CalendarInfo & {
  date: string;
  durationMinutes: number;
  slots: { start: string; end: string }[];
  /** Set when the external calendar couldn't be checked (slots then come from bookings only). */
  warning: string | null;
};

const availabilitySchema = z.object({
  date: z.string().refine(isDate, "Pick a valid date."),
  durationMinutes: z.coerce
    .number()
    .refine((n) => (DURATIONS as readonly number[]).includes(n), "Pick a listed duration."),
  excludeAppointmentId: recordId.optional(),
});

/**
 * Free slots on a date: workday hours in the workspace zone minus this
 * workspace's bookings and, when Google Calendar is on, its busy times. The
 * slot is checked again by the database and the calendar when it is booked.
 */
export async function getAvailability(
  ctx: Ctx,
  input: { date: string; durationMinutes: number; excludeAppointmentId?: string },
  now = new Date(),
): Promise<Availability> {
  const parsed = availabilitySchema.safeParse(input);
  if (!parsed.success)
    throw new AppError("invalid_input", parsed.error.issues[0]?.message ?? "Invalid request.");
  const { date, durationMinutes, excludeAppointmentId } = parsed.data;
  const info = await calendarInfo(ctx);
  const day: TimeRange = {
    start: zonedInstant(date, 0, info.timeZone),
    end: zonedInstant(addDays(date, 1), 0, info.timeZone),
  };

  let query = ctx.supabase
    .from("appointments")
    .select("id, starts_at, ends_at")
    .eq("workspace_id", ctx.workspace.id)
    .in("status", [...BLOCKING_STATUSES])
    .lt("starts_at", day.end.toISOString())
    .gt("ends_at", day.start.toISOString());
  if (excludeAppointmentId) query = query.neq("id", excludeAppointmentId);
  const { data, error } = await query;
  if (error) throw toAppError(error);
  const busy: TimeRange[] = data.map((a) => ({
    start: new Date(a.starts_at),
    end: new Date(a.ends_at),
  }));

  let warning: string | null = null;
  if (info.mode === "google") {
    try {
      busy.push(...(await calendarFor({ isDemo: ctx.isDemo }).calendar.freeBusy(day)));
    } catch (e) {
      const message =
        e instanceof CalendarError ? e.message : "Google Calendar could not be checked.";
      logger.warn("calendar.freebusy_failed", {
        kind: e instanceof CalendarError ? e.kind : "error",
      });
      warning = `${message} Slots below only exclude meetings booked here; the time is checked again before booking.`;
    }
  }

  const slots = slotsForDay({ date, timeZone: info.timeZone, durationMinutes, busy, now }).map(
    (s) => ({
      start: s.start.toISOString(),
      end: s.end.toISOString(),
    }),
  );
  return { ...info, date, durationMinutes, slots, warning };
}

const slotSchema = z.object({
  start: z.iso.datetime({ offset: true }),
  durationMinutes: z.coerce
    .number()
    .refine((n) => (DURATIONS as readonly number[]).includes(n), "Pick a listed duration."),
});

const meetingSchema = slotSchema.extend({
  leadId: recordId,
  title: z.string().trim().min(1, "Add a title.").max(200),
  notes: z.string().trim().max(2000).optional(),
  requestId: z.string().min(8).max(100),
});

export type MeetingRequest = { appointmentId: string; jobId: string | null; reused: boolean };

const rpcResultSchema = z.object({
  appointment_id: recordId,
  job_id: recordId.nullable(),
  reused: z.boolean(),
});

const toResult = (data: unknown): MeetingRequest => {
  const r = rpcResultSchema.parse(data);
  return { appointmentId: r.appointment_id, jobId: r.job_id, reused: r.reused };
};

function slotError(error: { code?: string; message?: string }) {
  const appError = toAppError(error);
  if (appError.kind === "slot_taken")
    return new AppError("slot_taken", "That time was just booked. Pick another slot.", error);
  if (appError.kind === "invalid_state")
    return new AppError(
      "invalid_state",
      "This meeting can't be changed in its current state.",
      error,
    );
  if (appError.kind === "rate_limited")
    return new AppError(
      "rate_limited",
      "This demo workspace reached its meeting limit. Try again later.",
      error,
    );
  if (appError.kind === "invalid_input" && error.message?.includes("future"))
    return new AppError("invalid_input", "Pick a time in the future.", error);
  return appError;
}

const requireBooker = (ctx: Ctx) => {
  if (!ctx.can("meetings.book")) throw new AppError("forbidden", "Your role can't book meetings.");
};

/** Holds the slot (no double booking) and queues the calendar event. */
export async function requestMeeting(
  ctx: Ctx,
  input: z.input<typeof meetingSchema>,
): Promise<MeetingRequest> {
  requireBooker(ctx);
  const parsed = meetingSchema.safeParse(input);
  if (!parsed.success)
    throw new AppError("invalid_input", parsed.error.issues[0]?.message ?? "Invalid meeting.");
  const m = parsed.data;
  const start = new Date(m.start);
  const { data, error } = await ctx.supabase.rpc("request_appointment", {
    p_lead_id: m.leadId,
    p_title: m.title,
    p_starts_at: start.toISOString(),
    p_ends_at: new Date(start.getTime() + m.durationMinutes * 60_000).toISOString(),
    p_timezone: await workspaceTimeZone(ctx),
    p_notes: m.notes ?? "",
    p_idempotency_key: `meeting:${m.requestId}`,
  });
  if (error) throw slotError(error);
  return toResult(data);
}

const rescheduleSchema = slotSchema.extend({
  appointmentId: recordId,
  requestId: z.string().min(8).max(100),
});

export async function rescheduleMeeting(
  ctx: Ctx,
  input: z.input<typeof rescheduleSchema>,
): Promise<MeetingRequest> {
  requireBooker(ctx);
  const parsed = rescheduleSchema.safeParse(input);
  if (!parsed.success)
    throw new AppError("invalid_input", parsed.error.issues[0]?.message ?? "Invalid time.");
  const r = parsed.data;
  const start = new Date(r.start);
  const { data, error } = await ctx.supabase.rpc("reschedule_appointment", {
    p_appointment_id: r.appointmentId,
    p_starts_at: start.toISOString(),
    p_ends_at: new Date(start.getTime() + r.durationMinutes * 60_000).toISOString(),
    p_timezone: await workspaceTimeZone(ctx),
    p_request_key: r.requestId,
  });
  if (error) throw slotError(error);
  return toResult(data);
}

export async function cancelMeeting(
  ctx: Ctx,
  input: { appointmentId: string; reason?: string },
): Promise<MeetingRequest> {
  requireBooker(ctx);
  const id = recordId.safeParse(input.appointmentId);
  if (!id.success) throw new AppError("not_found", "That meeting doesn't exist.");
  const { data, error } = await ctx.supabase.rpc("cancel_appointment", {
    p_appointment_id: id.data,
    p_reason: (input.reason ?? "").slice(0, 500),
  });
  if (error) throw slotError(error);
  return toResult(data);
}

/** After an unclear create result: a person says whether the event exists. */
export async function resolveMeeting(
  ctx: Ctx,
  input: { appointmentId: string; created: boolean; note?: string },
): Promise<void> {
  requireBooker(ctx);
  const id = recordId.safeParse(input.appointmentId);
  if (!id.success) throw new AppError("not_found", "That meeting doesn't exist.");
  const { error } = await ctx.supabase.rpc("resolve_appointment", {
    p_appointment_id: id.data,
    p_created: input.created,
    p_note: (input.note ?? "").slice(0, 300),
  });
  if (error) throw slotError(error);
}
