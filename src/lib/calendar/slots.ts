import { addDays, dateInZone, overlaps, weekdayOf, zonedInstant, type TimeRange } from "./time";

/** Bookable hours in the workspace's time zone, Monday to Friday. */
export const WORKDAY = { startMinute: 9 * 60, endMinute: 17 * 60 } as const;
export const SLOT_STEP_MINUTES = 30;
export const DURATIONS = [15, 30, 45, 60] as const;
export type Duration = (typeof DURATIONS)[number];
/** Slots must start at least this far ahead, so a person has time to confirm. */
export const MIN_LEAD_MINUTES = 15;

export const isWeekend = (date: string) => [0, 6].includes(weekdayOf(date));

/**
 * Free slots on a date: workday hours in the zone, every 30 minutes, not in the
 * past (plus a short lead time), not overlapping any busy interval.
 */
export function slotsForDay(a: {
  date: string;
  timeZone: string;
  durationMinutes: number;
  busy: TimeRange[];
  now: Date;
}): TimeRange[] {
  if (isWeekend(a.date)) return [];
  const earliest = a.now.getTime() + MIN_LEAD_MINUTES * 60_000;
  const slots: TimeRange[] = [];
  for (
    let m = WORKDAY.startMinute;
    m + a.durationMinutes <= WORKDAY.endMinute;
    m += SLOT_STEP_MINUTES
  ) {
    const start = zonedInstant(a.date, m, a.timeZone);
    const end = new Date(start.getTime() + a.durationMinutes * 60_000);
    if (start.getTime() < earliest) continue;
    if (a.busy.some((b) => overlaps({ start, end }, b))) continue;
    slots.push({ start, end });
  }
  return slots;
}

/** Today's date in the zone, or the next weekday if today is a weekend. */
export function nextWorkday(timeZone: string, now = new Date()): string {
  let date = dateInZone(now, timeZone);
  while (isWeekend(date)) date = addDays(date, 1);
  return date;
}
