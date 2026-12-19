import "server-only";
import { z } from "zod";
import { overlaps } from "@/lib/calendar/time";
import { calendarFor, inviteeFor } from "@/lib/integrations/calendar/registry";
import { simulatedCalendar } from "@/lib/integrations/calendar/simulated";
import { CalendarError, eventIdFor, type CalendarAdapter } from "@/lib/integrations/calendar/types";
import { logger } from "@/lib/logger";
import { recordId } from "@/lib/validation/ids";
import { ExecutionRecorder } from "@/services/jobs/execution";
import {
  orchestrationOf,
  PermanentJobError,
  type Job,
  type JobDeps,
  type JobHandler,
} from "@/services/jobs/types";

type Db = Parameters<JobHandler>[0];

const payloadSchema = z.object({ appointmentId: recordId });

async function loadAppointment(db: Db, job: Job) {
  const payload = payloadSchema.safeParse(job.payload);
  if (!payload.success) throw new PermanentJobError("Job payload is invalid.", false);
  const { data, error } = await db
    .from("appointments")
    .select("*, leads(email, full_name), workspaces(is_demo)")
    .eq("workspace_id", job.workspace_id)
    .eq("id", payload.data.appointmentId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new PermanentJobError("The meeting no longer exists.", false);
  return data;
}

type Appt = Awaited<ReturnType<typeof loadAppointment>>;

async function record(
  db: Db,
  appointmentId: string,
  outcome: "confirmed" | "failed" | "needs_review" | "synced",
  extra: {
    provider?: string;
    eventId?: string;
    meetingUrl?: string | null;
    error?: string | null;
  } = {},
) {
  const { error } = await db.rpc("record_appointment_result", {
    p_appointment_id: appointmentId,
    p_outcome: outcome,
    p_provider: extra.provider,
    p_provider_event_id: extra.eventId,
    p_meeting_url: extra.meetingUrl ?? undefined,
    p_error: extra.error ?? undefined,
  });
  if (error) throw error;
}

/** The calendar a stored event lives in (not whatever is configured now). */
function calendarOf(appt: Appt, deps: JobDeps): CalendarAdapter {
  if (deps.calendar) return deps.calendar;
  if (appt.provider === "simulated") return simulatedCalendar;
  const choice = calendarFor({ isDemo: appt.workspaces?.is_demo ?? true });
  if (choice.calendar.name !== "google_calendar")
    throw new PermanentJobError(
      "This event is in Google Calendar, which is no longer enabled. Update it there by hand.",
      false,
    );
  return choice.calendar;
}

/**
 * Workflow E: re-check the slot on the calendar, create the event once, then
 * confirm the meeting and move the lead. Never retried: an unclear create
 * result (timeout, 5xx) marks the meeting needs_review for a person.
 */
export const createEventHandler: JobHandler = async (db, job, deps) => {
  const appt = await loadAppointment(db, job);
  if (appt.status !== "proposed") {
    return { status: "succeeded", summary: `Nothing to do: the meeting is ${appt.status}.` };
  }

  let calendar: CalendarAdapter;
  try {
    calendar = deps.calendar ?? calendarFor({ isDemo: appt.workspaces?.is_demo ?? true }).calendar;
  } catch (error) {
    const message = error instanceof CalendarError ? error.message : "Calendar is not configured.";
    await record(db, appt.id, "failed", { error: message });
    throw new PermanentJobError(message, false);
  }

  const exec = await ExecutionRecorder.start(db, {
    workspaceId: job.workspace_id,
    workflowKey: "appointment_scheduling",
    trigger: "manual",
    jobId: job.id,
    leadId: appt.lead_id,
    correlationId: job.correlation_id,
    isSimulated: calendar.simulated,
    ...orchestrationOf(deps),
  });
  const slot = { start: new Date(appt.starts_at), end: new Date(appt.ends_at) };
  const eventId = eventIdFor(appt.id);
  let eventExists = false;

  try {
    await exec.step("check_availability", "integration", async (detail) => {
      detail.provider = calendar.simulated ? "simulated" : "google_calendar";
      const busy = await calendar.freeBusy(slot);
      detail.busyCount = busy.length;
      if (busy.some((b) => overlaps(slot, b)))
        throw new PermanentJobError(
          "The calendar already has an event at that time. Pick another slot.",
          false,
        );
    });

    let created: Awaited<ReturnType<CalendarAdapter["createEvent"]>>;
    try {
      created = await exec.step("create_event", "integration", async (detail) => {
        const invitee = appt.leads?.email ? inviteeFor(calendar, appt.leads.email) : null;
        detail.provider = calendar.simulated ? "simulated" : "google_calendar";
        detail.invited = invitee !== null;
        return calendar.createEvent({
          eventId,
          title: appt.title,
          description: [appt.notes, "Booked in LeadPilot AI."].filter(Boolean).join("\n\n"),
          start: slot.start,
          end: slot.end,
          timeZone: appt.timezone,
          attendeeEmail: invitee,
        });
      });
    } catch (error) {
      if (error instanceof CalendarError && error.kind === "unknown_outcome") {
        await record(db, appt.id, "needs_review", {
          provider: calendar.name,
          eventId,
          error: error.message,
        });
        await exec.finish("needs_review", error.message);
        return {
          status: "needs_review",
          summary: error.message,
          notify: {
            title: "Meeting needs review",
            body: `${error.message} Check the calendar, then mark the meeting as created or not.`,
          },
        };
      }
      throw error;
    }

    eventExists = true;
    await exec.step("update_pipeline", "database", async () => {
      await record(db, appt.id, "confirmed", {
        provider: calendar.name,
        eventId: created.eventId,
        meetingUrl: created.htmlLink,
      });
    });
    await exec.finish("succeeded");
    return {
      status: "succeeded",
      summary: `${calendar.simulated ? "Simulated: " : ""}event created`,
    };
  } catch (error) {
    const message =
      error instanceof CalendarError || error instanceof PermanentJobError
        ? error.message
        : "Booking failed unexpectedly.";
    if (eventExists) {
      // The event is in the calendar but the meeting wasn't confirmed here: a person decides.
      const note = `The calendar event was created, but the meeting could not be confirmed here (${message}).`;
      await exec.finish("needs_review", note);
      await record(db, appt.id, "needs_review", { error: note }).catch(() => undefined);
      return { status: "needs_review", summary: note };
    }
    await exec.finish("failed", message);
    // Nothing was created (an unclear create returned above): free the slot.
    await record(db, appt.id, "failed", { error: message }).catch((e: unknown) =>
      logger.error("calendar.record_failed", { code: (e as { code?: string }).code }),
    );
    throw new PermanentJobError(message, false);
  }
};

/** Moves or cancels the stored event. Idempotent, so transient errors retry. */
function eventChangeHandler(kind: "move" | "cancel"): JobHandler {
  return async (db, job, deps) => {
    const appt = await loadAppointment(db, job);
    if (!appt.provider_event_id)
      return { status: "succeeded", summary: "No calendar event to change." };
    if (kind === "move" && appt.status === "cancelled")
      return { status: "succeeded", summary: "Meeting was cancelled; nothing to move." };

    try {
      const calendar = calendarOf(appt, deps);
      if (kind === "move") {
        await calendar.moveEvent(appt.provider_event_id, {
          start: new Date(appt.starts_at),
          end: new Date(appt.ends_at),
          timeZone: appt.timezone,
        });
      } else {
        await calendar.cancelEvent(appt.provider_event_id);
      }
      await record(db, appt.id, "synced", { error: null });
      return { status: "succeeded", summary: kind === "move" ? "Event moved" : "Event cancelled" };
    } catch (error) {
      const transient = error instanceof CalendarError && error.transient;
      const message =
        error instanceof CalendarError || error instanceof PermanentJobError
          ? error.message
          : "Calendar update failed unexpectedly.";
      if (!transient || job.attempts >= job.max_attempts) {
        const note = `Calendar not updated: ${message}`;
        await record(db, appt.id, "synced", { error: note }).catch(() => undefined);
      }
      if (!transient) throw new PermanentJobError(message, false);
      throw error;
    }
  };
}

export const moveEventHandler = eventChangeHandler("move");
export const cancelEventHandler = eventChangeHandler("cancel");
