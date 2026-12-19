/**
 * Reporting periods in the workspace's time zone. A period is a run of whole
 * calendar days [from, to); the comparison period is the same span right
 * before it, cut at the same elapsed point so a partial "today" is compared
 * with an equally partial day.
 */

export const PRESETS = ["7", "30", "90"] as const;
export type Preset = (typeof PRESETS)[number];
export type RangeKey = Preset | "custom";
export type Bucket = "day" | "week" | "month";

export const DEFAULT_RANGE: Preset = "30";
export const MAX_CUSTOM_DAYS = 366;

export type Period = {
  key: RangeKey;
  /** Inclusive calendar dates in the workspace time zone (YYYY-MM-DD). */
  fromDate: string;
  toDate: string;
  days: number;
  from: Date;
  /** Exclusive; `now` while the period includes today. */
  to: Date;
  prevFrom: Date;
  prevTo: Date;
  bucket: Bucket;
  timeZone: string;
};

export type ParsedRange = { period: Period; notice: string | null };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

/** Calendar date (YYYY-MM-DD) of an instant in a time zone. */
export function dateInZone(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Offset of a time zone from UTC at an instant, in ms (positive east of UTC). */
export function offsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(instant);
  const n = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  const asUtc = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second"));
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The instant a calendar date starts in a time zone (DST-safe). */
export function startOfDate(date: string, timeZone: string): Date {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const guess = Date.UTC(y, m - 1, d);
  let instant = guess - offsetMs(new Date(guess), timeZone);
  // A second pass settles dates where the offset changes near midnight.
  instant = guess - offsetMs(new Date(instant), timeZone);
  return new Date(instant);
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function daysBetween(fromDate: string, toDate: string): number {
  return Math.round((Date.parse(toDate) - Date.parse(fromDate)) / DAY_MS) + 1;
}

const isValidDate = (s: string) => DATE.test(s) && addDays(s, 0) === s;

export const bucketFor = (days: number): Bucket =>
  days <= 31 ? "day" : days <= 184 ? "week" : "month";

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

function build(
  key: RangeKey,
  fromDate: string,
  toDate: string,
  now: Date,
  timeZone: string,
): Period {
  const days = daysBetween(fromDate, toDate);
  const from = startOfDate(fromDate, timeZone);
  const endOfRange = startOfDate(addDays(toDate, 1), timeZone);
  const to = endOfRange < now ? endOfRange : now;
  const prevFrom = startOfDate(addDays(fromDate, -days), timeZone);
  const prevTo = new Date(to.getTime() - (from.getTime() - prevFrom.getTime()));
  return {
    key,
    fromDate,
    toDate,
    days,
    from,
    to,
    prevFrom,
    prevTo,
    bucket: bucketFor(days),
    timeZone,
  };
}

/** Reads `?range=7|30|90|custom&from=&to=`; anything invalid falls back to 30 days. */
export function parseRange(
  params: { range?: string | string[]; from?: string | string[]; to?: string | string[] },
  now: Date,
  timeZone: string,
): ParsedRange {
  const tz = isValidTimeZone(timeZone) ? timeZone : "UTC";
  const today = dateInZone(now, tz);
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
  const range = one(params.range);
  const preset = (n: Preset) => build(n, addDays(today, -(Number(n) - 1)), today, now, tz);

  if (range === "custom") {
    const fromDate = one(params.from) ?? "";
    const toDate = one(params.to) ?? "";
    const problem =
      !isValidDate(fromDate) || !isValidDate(toDate)
        ? "Pick a start and an end date."
        : fromDate > toDate
          ? "The start date is after the end date."
          : toDate > today
            ? "The end date is in the future."
            : daysBetween(fromDate, toDate) > MAX_CUSTOM_DAYS
              ? `Ranges are limited to ${MAX_CUSTOM_DAYS} days.`
              : null;
    if (!problem) return { period: build("custom", fromDate, toDate, now, tz), notice: null };
    return { period: preset(DEFAULT_RANGE), notice: `${problem} Showing the last 30 days.` };
  }
  const key = (PRESETS as readonly string[]).includes(range ?? "")
    ? (range as Preset)
    : DEFAULT_RANGE;
  return { period: preset(key), notice: null };
}

/** Start date (YYYY-MM-DD) of the bucket a calendar date falls in; weeks start on Monday. */
export function bucketStart(date: string, bucket: Bucket): string {
  if (bucket === "day") return date;
  if (bucket === "month") return `${date.slice(0, 7)}-01`;
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(date, -((weekday + 6) % 7));
}

/** Every bucket start in the period, in order. */
export function bucketStarts(period: Pick<Period, "fromDate" | "toDate" | "bucket">): string[] {
  const out: string[] = [];
  let cursor = bucketStart(period.fromDate, period.bucket);
  while (cursor <= period.toDate) {
    out.push(cursor);
    cursor =
      period.bucket === "day"
        ? addDays(cursor, 1)
        : period.bucket === "week"
          ? addDays(cursor, 7)
          : `${new Date(Date.UTC(Number(cursor.slice(0, 4)), Number(cursor.slice(5, 7)), 1)).toISOString().slice(0, 10)}`;
  }
  return out;
}

const fmt = (date: string, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { ...opts, timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );

export const formatDay = (date: string) => fmt(date, { month: "short", day: "numeric" });

export function bucketLabel(start: string, bucket: Bucket): string {
  if (bucket === "month") return fmt(start, { month: "short", year: "numeric" });
  return bucket === "week" ? `Week of ${formatDay(start)}` : formatDay(start);
}

/** "Last 30 days" or "Nov 2 – Dec 1, 2026". */
export function periodLabel(period: Period): string {
  if (period.key !== "custom") return `Last ${period.days} days`;
  const sameYear = period.fromDate.slice(0, 4) === period.toDate.slice(0, 4);
  const start = fmt(
    period.fromDate,
    sameYear
      ? { month: "short", day: "numeric" }
      : { month: "short", day: "numeric", year: "numeric" },
  );
  return `${start} – ${fmt(period.toDate, { month: "short", day: "numeric", year: "numeric" })}`;
}

/** "previous 30 days" — what the deltas compare against. */
export const comparisonLabel = (period: Period) =>
  period.days === 1 ? "previous day" : `previous ${period.days} days`;
