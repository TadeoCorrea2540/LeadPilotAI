import { Badge } from "@/components/ui/badge";
import { QUALIFICATION_META, type QualificationKey } from "./labels";

export function QualificationBadge({ value }: { value: QualificationKey }) {
  const meta = QUALIFICATION_META[value] ?? QUALIFICATION_META.unscored;
  return (
    <Badge variant={meta.variant} dot={value !== "unscored"} title={meta.description}>
      {meta.label}
    </Badge>
  );
}

/** Score with its provenance: overridden by a person, or produced by the simulated provider. */
export function ScoreValue({
  score,
  overridden,
  simulated,
}: {
  score: number | null;
  overridden: boolean;
  simulated: boolean;
}) {
  if (score === null) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className="font-medium tabular-nums">{score}</span>
      {overridden ? (
        <Badge variant="outline" title="Score set manually by an admin">
          Override
        </Badge>
      ) : simulated ? (
        <Badge variant="simulated" title="Scored by the simulated AI provider">
          Sim
        </Badge>
      ) : null}
    </span>
  );
}
