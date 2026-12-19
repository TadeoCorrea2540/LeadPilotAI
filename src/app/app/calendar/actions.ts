"use server";

import { after } from "next/server";
import { refresh } from "next/cache";
import { requireMember } from "@/lib/auth/session";
import { userMessage } from "@/lib/db/errors";
import {
  cancelMeeting,
  getAvailability,
  requestMeeting,
  rescheduleMeeting,
  resolveMeeting,
  type Availability,
  type MeetingRequest,
} from "@/services/calendar/scheduling";
import { dispatchJob } from "@/services/jobs/dispatch";

export type CalendarActionResult = { ok: true; message: string } | { ok: false; message: string };

const start = (r: MeetingRequest) => {
  if (r.jobId && !r.reused) {
    const jobId = r.jobId;
    after(() => dispatchJob(jobId));
  }
};

async function run(fn: () => Promise<unknown>, message: string): Promise<CalendarActionResult> {
  try {
    await fn();
  } catch (error) {
    return { ok: false, message: userMessage(error) };
  }
  refresh();
  return { ok: true, message };
}

export async function availabilityAction(input: {
  date: string;
  durationMinutes: number;
  excludeAppointmentId?: string;
}): Promise<{ ok: true; availability: Availability } | { ok: false; message: string }> {
  try {
    const ctx = await requireMember("meetings.book");
    return { ok: true, availability: await getAvailability(ctx, input) };
  } catch (error) {
    return { ok: false, message: userMessage(error) };
  }
}

export async function requestMeetingAction(input: {
  leadId: string;
  title: string;
  notes?: string;
  start: string;
  durationMinutes: number;
  requestId: string;
}) {
  return run(async () => {
    const ctx = await requireMember("meetings.book");
    start(await requestMeeting(ctx, input));
  }, "Meeting requested. The calendar event is being created.");
}

export async function rescheduleMeetingAction(input: {
  appointmentId: string;
  start: string;
  durationMinutes: number;
  requestId: string;
}) {
  return run(async () => {
    const ctx = await requireMember("meetings.book");
    start(await rescheduleMeeting(ctx, input));
  }, "Meeting moved.");
}

export async function cancelMeetingAction(input: { appointmentId: string; reason?: string }) {
  return run(async () => {
    const ctx = await requireMember("meetings.book");
    start(await cancelMeeting(ctx, input));
  }, "Meeting cancelled.");
}

export async function resolveMeetingAction(input: {
  appointmentId: string;
  created: boolean;
  note?: string;
}) {
  return run(
    async () => {
      const ctx = await requireMember("meetings.book");
      await resolveMeeting(ctx, input);
    },
    input.created ? "Marked as booked." : "Marked as not booked; the slot is free again.",
  );
}
