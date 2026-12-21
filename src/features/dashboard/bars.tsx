import type { SplitPart } from "@/lib/analytics/metrics";
import { ScrollBox } from "@/components/ui/scroll-box";
import { cn } from "@/lib/utils";
import { count, share } from "./format";

/** Fixed categorical order; "not scored" is the de-emphasis gray, not a fourth hue. */
const SPLIT_COLOR: Record<SplitPart["key"], string> = {
  qualified: "bg-chart-1",
  not_qualified: "bg-chart-2",
  needs_review: "bg-chart-3",
  unscored: "bg-chart-axis",
};

/** Thin segmented bar with the figures listed beside it (no text on the fills). */
export function SplitBar({ parts, total }: { parts: SplitPart[]; total: number }) {
  const visible = parts.filter((p) => p.count > 0);
  return (
    <div className="grid gap-4">
      <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full" role="presentation">
        {visible.map((p) => (
          <span
            key={p.key}
            className={cn("h-full first:rounded-l-full last:rounded-r-full", SPLIT_COLOR[p.key])}
            style={{ width: `${(p.count / total) * 100}%` }}
          />
        ))}
      </div>
      <ul className="grid gap-2.5">
        {parts.map((p) => (
          <li
            key={p.key}
            className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-baseline gap-x-2.5"
            data-part={p.key}
          >
            <span
              className={cn("size-2.5 translate-y-px rounded-xs", SPLIT_COLOR[p.key])}
              aria-hidden
            />
            <span className="min-w-0 text-sm">
              {p.label}
              {p.detail ? (
                <span className="block truncate text-xs text-muted-foreground">{p.detail}</span>
              ) : null}
            </span>
            <span className="text-sm font-medium tabular-nums">{count(p.count)}</span>
            <span className="w-10 text-right text-xs text-muted-foreground tabular-nums">
              {share(p.share)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export type BarRow = { key: string; label: string; sub?: string; value: number };

/**
 * Horizontal bars on one baseline, one hue, value at the tip. Ranked rows
 * (sources) come largest first; ordered rows (funnel steps) keep their order.
 */
export function HorizontalBars({ rows, max }: { rows: BarRow[]; max?: number }) {
  const top = Math.max(1, max ?? Math.max(...rows.map((r) => r.value)));
  return (
    <ul className="grid gap-3">
      {rows.map((r) => (
        <li key={r.key} className="grid gap-1" data-row={r.key}>
          <p className="flex items-baseline justify-between gap-2 text-sm">
            <span className="truncate">{r.label}</span>
            {r.sub ? (
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{r.sub}</span>
            ) : null}
          </p>
          <div className="flex items-center gap-2">
            <div className="h-3 flex-1">
              <div
                className="h-full rounded-r-[4px] bg-chart-1"
                style={{ width: `${(r.value / top) * 100}%`, minWidth: r.value > 0 ? 2 : 0 }}
              />
            </div>
            <span className="w-8 text-right text-sm font-medium tabular-nums">
              {count(r.value)}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The accessible twin of a chart: a plain table. */
export function DataTable({
  caption,
  columns,
  rows,
}: {
  caption: string;
  columns: string[];
  rows: (string | number)[][];
}) {
  return (
    <ScrollBox label={`${caption}, scrolls sideways`}>
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted-foreground">
            {columns.map((c, i) => (
              <th key={c} scope="col" className={cn("py-1.5 font-medium", i > 0 && "text-right")}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r} className="border-b border-border last:border-0">
              {row.map((cell, i) =>
                i === 0 ? (
                  <th key={i} scope="row" className="py-1.5 text-left font-normal">
                    {cell}
                  </th>
                ) : (
                  <td key={i} className="py-1.5 text-right tabular-nums">
                    {typeof cell === "number" ? count(cell) : cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollBox>
  );
}
