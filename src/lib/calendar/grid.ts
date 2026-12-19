import { addDays, startOfWeek } from "./time";

export const CALENDAR_VIEWS = ["month", "week", "agenda"] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];

/** Weeks (Monday first) covering the month of `date`, as calendar dates. */
export function monthGrid(date: string): string[][] {
  const first = `${date.slice(0, 7)}-01`;
  const month = date.slice(0, 7);
  const weeks: string[][] = [];
  let day = startOfWeek(first);
  do {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(day, i)));
    day = addDays(day, 7);
  } while (day.slice(0, 7) === month);
  return weeks;
}

export const weekDays = (date: string) => {
  const monday = startOfWeek(date);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
};

/** First and last date a view shows, and where the previous/next buttons go. */
export function viewRange(view: CalendarView, date: string) {
  if (view === "month") {
    const weeks = monthGrid(date);
    const [y, m] = date.split("-").map(Number) as [number, number];
    const shift = (n: number) => new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
    return { from: weeks[0]![0]!, to: weeks.at(-1)![6]!, prev: shift(-1), next: shift(1) };
  }
  if (view === "week") {
    const days = weekDays(date);
    return {
      from: days[0]!,
      to: days[6]!,
      prev: addDays(days[0]!, -7),
      next: addDays(days[0]!, 7),
    };
  }
  // Agenda: 14 days from the date.
  return { from: date, to: addDays(date, 13), prev: addDays(date, -14), next: addDays(date, 14) };
}
