import "server-only";
import { googleAccessToken, GoogleAuthError, type GoogleOAuthConfig } from "../google/oauth";
import {
  CalendarError,
  type CalendarAdapter,
  type CalendarEventInput,
  type TimeRange,
} from "./types";

/**
 * Google Calendar API v3 (developers.google.com/workspace/calendar/api/v3):
 *   POST   /freeBusy                                      busy intervals (scope calendar.freebusy)
 *   POST   /calendars/{calendarId}/events?sendUpdates=…   create with our own event id
 *   PATCH  /calendars/{calendarId}/events/{eventId}       move (scope calendar.events)
 *   DELETE /calendars/{calendarId}/events/{eventId}       cancel; 410 = already deleted
 */
export const GOOGLE_CALENDAR_API = "https://www.googleapis.com/calendar/v3";
const TIMEOUT_MS = 20_000;

type Config = GoogleOAuthConfig & {
  calendarId: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
};

type Reply = { status: number; json: Record<string, unknown> | null };

/** Google's error reason ("rateLimitExceeded"), if it looks like one. Nothing else is echoed. */
function reasonOf(json: Record<string, unknown> | null): string | null {
  const error = json?.error as { errors?: { reason?: unknown }[] } | undefined;
  const reason = error?.errors?.[0]?.reason;
  return typeof reason === "string" && /^[A-Za-z]{1,40}$/.test(reason) ? reason : null;
}

function failure(what: string, r: Reply): CalendarError {
  const reason = reasonOf(r.json);
  const tag = [`HTTP ${r.status}`, reason].filter(Boolean).join(", ");
  if (
    r.status === 429 ||
    (r.status === 403 && /RateLimitExceeded$|rateLimitExceeded/.test(reason ?? ""))
  )
    return new CalendarError(
      "rate_limited",
      `Google Calendar rate limit reached while trying to ${what}.`,
    );
  if (r.status === 401 || r.status === 403)
    return new CalendarError(
      "auth",
      `Google Calendar refused access while trying to ${what} (${tag}). Check the credentials and scopes.`,
    );
  if (r.status === 404 || r.status === 410)
    return new CalendarError(
      "not_found",
      `Google Calendar couldn't find it while trying to ${what} (${tag}).`,
    );
  if (r.status >= 500 || r.status === 408)
    return new CalendarError(
      "unavailable",
      `Google Calendar could not ${what} right now (${tag}).`,
    );
  return new CalendarError("invalid", `Google Calendar rejected the request to ${what} (${tag}).`);
}

const zoned = (instant: Date, timeZone: string) => ({ dateTime: instant.toISOString(), timeZone });

export type GoogleCalendar = CalendarAdapter & {
  /** Read-only check: calendars.get on the configured calendar (its time zone). */
  describe(): Promise<{ timeZone: string | null }>;
};

export function createGoogleCalendar(config: Config): GoogleCalendar {
  const base = (config.baseUrl ?? GOOGLE_CALENDAR_API).replace(/\/$/, "");
  const fetchImpl = config.fetchImpl ?? fetch;
  const timeoutMs = config.timeoutMs ?? TIMEOUT_MS;
  const calendar = encodeURIComponent(config.calendarId);

  async function token(what: string): Promise<string> {
    try {
      return await googleAccessToken(config, fetchImpl);
    } catch (error) {
      // Nothing reached the calendar yet: a definite failure.
      const message =
        error instanceof GoogleAuthError ? error.message : "Google authorization failed.";
      throw new CalendarError("auth", `${message} (while trying to ${what})`);
    }
  }

  /** `unclear`: a lost connection means the request may have been applied. */
  async function call(
    method: string,
    path: string,
    what: string,
    body?: unknown,
  ): Promise<Reply & { networkError?: true }> {
    const accessToken = await token(what);
    let res: Response;
    try {
      res = await fetchImpl(`${base}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${accessToken}`,
          accept: "application/json",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      return { status: 0, json: null, networkError: true };
    }
    const text = await res.text().catch(() => "");
    let json: Record<string, unknown> | null = null;
    try {
      const parsed: unknown = text ? JSON.parse(text) : null;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
        json = parsed as Record<string, unknown>;
    } catch {
      json = null;
    }
    return { status: res.status, json };
  }

  const ok = (r: Reply) => r.status >= 200 && r.status < 300;
  const unreachable = (what: string) =>
    new CalendarError("unavailable", `Google Calendar could not be reached to ${what}.`);

  return {
    name: "google_calendar",
    simulated: false,

    async describe() {
      const what = "read the calendar";
      const r = await call("GET", `/calendars/${calendar}`, what);
      if (r.networkError) throw unreachable(what);
      if (!ok(r)) throw failure(what, r);
      const tz = r.json?.timeZone;
      return {
        timeZone: typeof tz === "string" && /^[A-Za-z_/+\-0-9]{1,64}$/.test(tz) ? tz : null,
      };
    },

    async freeBusy(range: TimeRange) {
      const what = "check availability";
      const r = await call("POST", "/freeBusy", what, {
        timeMin: range.start.toISOString(),
        timeMax: range.end.toISOString(),
        items: [{ id: config.calendarId }],
      });
      if (r.networkError) throw unreachable(what);
      if (!ok(r)) throw failure(what, r);
      const entry = (r.json?.calendars as Record<string, unknown> | undefined)?.[
        config.calendarId
      ] as { busy?: { start?: unknown; end?: unknown }[]; errors?: unknown[] } | undefined;
      if (!entry || (entry.errors?.length ?? 0) > 0)
        throw new CalendarError(
          "invalid",
          "Google Calendar could not report availability for this calendar.",
        );
      return (entry.busy ?? []).flatMap((b) => {
        const start = typeof b.start === "string" ? new Date(b.start) : null;
        const end = typeof b.end === "string" ? new Date(b.end) : null;
        return start && end && !Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())
          ? [{ start, end }]
          : [];
      });
    },

    async createEvent(event: CalendarEventInput) {
      const what = "create the event";
      const sendUpdates = event.attendeeEmail ? "all" : "none";
      const r = await call(
        "POST",
        `/calendars/${calendar}/events?sendUpdates=${sendUpdates}`,
        what,
        {
          id: event.eventId,
          summary: event.title,
          ...(event.description ? { description: event.description } : {}),
          start: zoned(event.start, event.timeZone),
          end: zoned(event.end, event.timeZone),
          ...(event.attendeeEmail ? { attendees: [{ email: event.attendeeEmail }] } : {}),
        },
      );
      if (r.networkError || r.status >= 500 || r.status === 408)
        throw new CalendarError(
          "unknown_outcome",
          r.networkError
            ? "The connection to Google Calendar failed during the create; the event may or may not exist."
            : `Google Calendar returned HTTP ${r.status}; the event may or may not exist.`,
        );
      // Our id already exists: an earlier attempt created it.
      if (r.status === 409 && reasonOf(r.json) === "duplicate")
        return { eventId: event.eventId, htmlLink: null };
      if (!ok(r)) throw failure(what, r);
      const htmlLink = typeof r.json?.htmlLink === "string" ? r.json.htmlLink : null;
      return {
        eventId: event.eventId,
        htmlLink: htmlLink?.startsWith("https://") ? htmlLink : null,
      };
    },

    async moveEvent(eventId, change) {
      const what = "move the event";
      const r = await call(
        "PATCH",
        `/calendars/${calendar}/events/${encodeURIComponent(eventId)}?sendUpdates=all`,
        what,
        { start: zoned(change.start, change.timeZone), end: zoned(change.end, change.timeZone) },
      );
      if (r.networkError) throw unreachable(what);
      if (!ok(r)) throw failure(what, r);
    },

    async cancelEvent(eventId) {
      const what = "cancel the event";
      const r = await call(
        "DELETE",
        `/calendars/${calendar}/events/${encodeURIComponent(eventId)}?sendUpdates=all`,
        what,
      );
      if (r.networkError) throw unreachable(what);
      if (ok(r) || r.status === 404 || r.status === 410) return; // gone either way
      throw failure(what, r);
    },
  };
}
