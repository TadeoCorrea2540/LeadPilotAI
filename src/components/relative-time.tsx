import { formatTimeAgo } from "@/lib/format/time";

const dateTime = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });

/** "3 hours ago", with the exact date and time on hover. */
export function RelativeTime({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} title={dateTime.format(new Date(iso))} className="tabular-nums">
      {formatTimeAgo(iso)}
    </time>
  );
}
