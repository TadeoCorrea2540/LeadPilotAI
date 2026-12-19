export type TimeRange = { start: Date; end: Date };

export type CalendarEventInput = {
  /** Our id for the event (Google: base32hex, unique per calendar), so a repeat can't duplicate it. */
  eventId: string;
  title: string;
  description: string | null;
  start: Date;
  end: Date;
  /** IANA time zone the event is shown in. */
  timeZone: string;
  /** Invitee, only when allowed (see the registry). */
  attendeeEmail: string | null;
};

export type CreatedEvent = { eventId: string; htmlLink: string | null };

export type CalendarErrorKind =
  | "auth"
  | "invalid"
  | "not_found"
  | "rate_limited"
  | "unavailable"
  /** The create request may have reached the provider: the event might exist. */
  | "unknown_outcome";

/** A sanitized calendar failure: status and reason only, never tokens or response text. */
export class CalendarError extends Error {
  constructor(
    readonly kind: CalendarErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "CalendarError";
  }

  get transient(): boolean {
    return this.kind === "rate_limited" || this.kind === "unavailable";
  }
}

export interface CalendarAdapter {
  readonly name: "google_calendar" | "simulated";
  readonly simulated: boolean;
  /** Busy intervals on the calendar within the range. */
  freeBusy(range: TimeRange): Promise<TimeRange[]>;
  createEvent(event: CalendarEventInput): Promise<CreatedEvent>;
  /** Moves an event. Idempotent. */
  moveEvent(eventId: string, change: { start: Date; end: Date; timeZone: string }): Promise<void>;
  /** Deletes an event; one that is already gone counts as done. */
  cancelEvent(eventId: string): Promise<void>;
}

/**
 * Google event ids use base32hex (a–v, 0–9), 5–1024 chars. A uuid's hex digits
 * are a subset, so "lp" + the appointment id without dashes is a valid,
 * stable id: creating it twice can't make two events.
 */
export const eventIdFor = (appointmentId: string) =>
  `lp${appointmentId.replaceAll("-", "").toLowerCase()}`;
