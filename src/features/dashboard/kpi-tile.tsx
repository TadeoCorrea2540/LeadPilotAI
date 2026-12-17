import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import type { Kpi } from "@/lib/analytics/metrics";
import { cn } from "@/lib/utils";
import { count } from "./format";

const TONE = {
  good: "text-success-strong",
  bad: "text-danger-strong",
  neutral: "text-muted-foreground",
} as const;

function Change({ kpi, against }: { kpi: Kpi; against: string }) {
  const c = kpi.comparison;
  if (!c) return null;
  if (c.kind === "unavailable") {
    return <p className="text-xs text-muted-foreground">{c.reason}</p>;
  }
  const { delta } = c;
  const Icon =
    delta.direction === "up" ? ArrowUpRight : delta.direction === "down" ? ArrowDownRight : Minus;
  const sign = delta.value > 0 ? "+" : delta.value < 0 ? "−" : "";
  const amount =
    delta.kind === "percent"
      ? `${sign}${Math.abs(delta.value)}%`
      : `${sign}${Math.abs(delta.value)} pts`;
  return (
    <p className="flex flex-wrap items-center gap-x-1 text-xs">
      <span
        className={cn(
          "inline-flex items-center gap-0.5 font-medium tabular-nums",
          TONE[delta.tone],
        )}
      >
        <Icon className="size-3.5" aria-hidden />
        {amount}
      </span>
      <span className="text-muted-foreground">vs {against}</span>
    </p>
  );
}

/** Headline number with its change against the previous period (when comparable). */
export function KpiTile({ kpi, against }: { kpi: Kpi; against: string }) {
  const value =
    kpi.value === null ? "—" : kpi.unit === "score" ? kpi.value.toFixed(1) : count(kpi.value);
  return (
    <div
      className="grid content-start gap-1.5 rounded-lg border border-border bg-card p-4"
      data-kpi={kpi.key}
    >
      <dt className="text-xs font-medium text-muted-foreground">{kpi.label}</dt>
      <dd className="flex items-baseline gap-1">
        <span className="text-2xl font-semibold tracking-tight" data-kpi-value>
          {value}
        </span>
        {kpi.unit === "score" && kpi.value !== null ? (
          <span className="text-xs text-muted-foreground">/ 100</span>
        ) : null}
      </dd>
      <dd className="grid gap-0.5">
        <Change kpi={kpi} against={against} />
        <p className="text-xs text-muted-foreground">{kpi.hint}</p>
      </dd>
    </div>
  );
}
