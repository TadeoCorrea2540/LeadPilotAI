const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Compact relative time for past timestamps: "just now", "5m ago", "3h ago", "2d ago", then a date. */
export function formatTimeAgo(date: Date | string, now: Date = new Date()): string {
  const then = typeof date === "string" ? new Date(date) : date;
  const diff = now.getTime() - then.getTime();
  if (diff < MINUTE) return "just now";
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)}m ago`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)}h ago`;
  if (diff < 7 * DAY) return `${Math.floor(diff / DAY)}d ago`;
  return then.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/** Time left until `date`, rounded up: "45 min", "23 h", or "expired". */
export function formatTimeLeft(date: Date | string, now: Date = new Date()): string {
  const then = typeof date === "string" ? new Date(date) : date;
  const diff = then.getTime() - now.getTime();
  if (diff <= 0) return "expired";
  if (diff < HOUR) return `${Math.ceil(diff / MINUTE)} min`;
  return `${Math.ceil(diff / HOUR)} h`;
}
