import { dateInZone, dayLabel, timeLabel, zoneAbbreviation } from "@/lib/calendar/time";

/** "Tue, Dec 23 · 10:00 AM – 10:30 AM EST" in the given zone. */
export function meetingWhen(start: string | Date, end: string | Date, timeZone: string) {
  const s = new Date(start);
  const e = new Date(end);
  return `${dayLabel(dateInZone(s, timeZone))} · ${timeLabel(s, timeZone)} – ${timeLabel(e, timeZone)} ${zoneAbbreviation(s, timeZone)}`;
}
