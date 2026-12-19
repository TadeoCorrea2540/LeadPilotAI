import { addDays, dateInZone, offsetMs } from "@/lib/analytics/period";

export { addDays, dateInZone };

export type TimeRange = { start: Date; end: Date };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const isDate = (s: unknown): s is string =>
  typeof s === "string" && DATE.test(s) && addDays(s, 0) === s;

/** The instant a wall-clock time (minutes after midnight) on a date happens in a zone. DST-safe. */
export function zonedInstant(date: string, minutes: number, timeZone: string): Date {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const guess = Date.UTC(y, m - 1, d, 0, minutes);
  let instant = guess - offsetMs(new Date(guess), timeZone);
  instant = guess - offsetMs(new Date(instant), timeZone);
  return new Date(instant);
}

/** 0 = Sunday … 6 = Saturday, for a calendar date. */
export const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** Monday of the date's week. */
export const startOfWeek = (date: string) => addDays(date, -((weekdayOf(date) + 6) % 7));

export const overlaps = (a: TimeRange, b: TimeRange) => a.start < b.end && b.start < a.end;

/** Minutes after midnight of an instant in a zone (for placing it on a day). */
export function minutesInZone(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    hour: "numeric",
    minute: "numeric",
  }).formatToParts(instant);
  const n = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return n("hour") * 60 + n("minute");
}

/** "10:00" style label of an instant in a zone. */
export const timeLabel = (instant: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(
    instant,
  );

/** "Tue, Dec 23" style label of a calendar date. */
export const dayLabel = (date: string, opts: Intl.DateTimeFormatOptions = {}) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    ...opts,
  }).format(new Date(`${date}T00:00:00Z`));

/** Short zone name at an instant ("EST", "GMT+1"). */
export function zoneAbbreviation(instant: Date, timeZone: string): string {
  return (
    new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" })
      .formatToParts(instant)
      .find((p) => p.type === "timeZoneName")?.value ?? timeZone
  );
}
