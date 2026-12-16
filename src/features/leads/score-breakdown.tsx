import { CircleHelp, Info } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { SCORE_CATEGORIES, type CategoryScores } from "@/lib/scoring";
import { cn } from "@/lib/utils";

const CONFIDENCE_LABEL = {
  low: "Low confidence",
  medium: "Medium confidence",
  high: "High confidence",
} as const;

/** Per-category scores with the evidence the model cited and what it didn't know. */
export function ScoreBreakdown({ categories }: { categories: CategoryScores }) {
  return (
    <ul className="grid gap-4" aria-label="Score by category">
      {SCORE_CATEGORIES.map(({ key, label, max }) => {
        const c = categories[key];
        if (!c) return null;
        const pct = Math.round((c.score / max) * 100);
        return (
          <li key={key} className="grid gap-1.5" data-category={key}>
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="font-medium">{label}</span>
              <span className="text-muted-foreground tabular-nums">
                <span className="font-semibold text-foreground">{c.score}</span> / {max}
              </span>
            </div>
            <div
              className="h-1.5 overflow-hidden rounded-full bg-muted"
              role="meter"
              aria-label={`${label}: ${c.score} of ${max}`}
              aria-valuemin={0}
              aria-valuemax={max}
              aria-valuenow={c.score}
            >
              <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
            </div>
            {c.evidence.length ? (
              <ul className="grid gap-0.5 text-xs text-muted-foreground">
                {c.evidence.map((e, i) => (
                  <li key={i} className="flex gap-1.5">
                    <span
                      aria-hidden
                      className="mt-1.5 size-1 shrink-0 rounded-full bg-muted-foreground/60"
                    />
                    <span>{e}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {c.unknowns?.length ? (
              <p className="flex gap-1.5 text-xs text-warning-strong">
                <CircleHelp className="mt-px size-3.5 shrink-0" aria-hidden />
                <span>
                  <span className="font-medium">Unknown:</span> {c.unknowns.join("; ")}
                </span>
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export function ConfidenceBadge({ value }: { value: "low" | "medium" | "high" | null }) {
  if (!value) return null;
  return (
    <Badge variant={value === "low" ? "warning" : "neutral"} dot>
      {CONFIDENCE_LABEL[value]}
    </Badge>
  );
}

export function BulletList({
  items,
  tone = "default",
  empty,
}: {
  items: string[];
  tone?: "default" | "success" | "danger";
  empty?: string;
}) {
  if (!items.length) return empty ? <p className="text-sm text-muted-foreground">{empty}</p> : null;
  return (
    <ul className="grid gap-1 text-sm">
      {items.map((s, i) => (
        <li key={i} className="flex gap-2">
          <span
            aria-hidden
            className={cn(
              "mt-2 size-1.5 shrink-0 rounded-full",
              tone === "success"
                ? "bg-success"
                : tone === "danger"
                  ? "bg-danger"
                  : "bg-muted-foreground",
            )}
          />
          <span>{s}</span>
        </li>
      ))}
    </ul>
  );
}

export function SimulatedNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
      <Info className="mt-px size-3.5 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}
