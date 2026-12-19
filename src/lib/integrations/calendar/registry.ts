import "server-only";
import { serverEnv } from "@/lib/env/server";
import { emailDomain } from "@/lib/leads/normalize";
import { createGoogleCalendar } from "./google";
import { simulatedCalendar } from "./simulated";
import { CalendarError, type CalendarAdapter } from "./types";

export type CalendarMode = "demo" | "simulated" | "google";
export type CalendarChoice = { calendar: CalendarAdapter; mode: CalendarMode };

/** Where events go for a workspace, without building the client. */
export function calendarModeFor(workspace: { isDemo: boolean }): CalendarMode {
  if (workspace.isDemo) return "demo";
  return serverEnv().CALENDAR_SYNC === "google" ? "google" : "simulated";
}

/**
 * Demo workspaces always simulate. Google Calendar is an explicit opt-in
 * (CALENDAR_SYNC=google); when it is on but misconfigured we refuse rather
 * than quietly simulating an event the user expects to be real.
 */
export function calendarFor(workspace: { isDemo: boolean }): CalendarChoice {
  const mode = calendarModeFor(workspace);
  if (mode !== "google") return { calendar: simulatedCalendar, mode };
  const env = serverEnv();
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN, GOOGLE_CALENDAR_ID } = env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REFRESH_TOKEN || !GOOGLE_CALENDAR_ID) {
    throw new CalendarError(
      "auth",
      "Google Calendar is enabled but the Google credentials or GOOGLE_CALENDAR_ID are missing.",
    );
  }
  return {
    calendar: createGoogleCalendar({
      clientId: GOOGLE_CLIENT_ID,
      clientSecret: GOOGLE_CLIENT_SECRET,
      refreshToken: GOOGLE_REFRESH_TOKEN,
      calendarId: GOOGLE_CALENDAR_ID,
    }),
    mode,
  };
}

/**
 * The lead is invited (Google emails them) only from a live calendar and only
 * when their domain is on the development allow-list; otherwise the event is
 * created without attendees.
 */
export function inviteeFor(calendar: CalendarAdapter, email: string): string | null {
  if (calendar.simulated) return null;
  const domain = emailDomain(email);
  return domain && serverEnv().EMAIL_ALLOWED_RECIPIENT_DOMAINS.includes(domain) ? email : null;
}
