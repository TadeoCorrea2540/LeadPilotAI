import { CircleCheck, CircleDashed, CircleX, Loader2, MinusCircle } from "lucide-react";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type ExecutionItem = {
  id: string;
  workflowKey: string;
  status: string;
  isSimulated: boolean;
  error: string | null;
  startedAt: string;
  durationMs: number | null;
  trigger: string;
  events: {
    sequence: number;
    stepKey: string;
    stepType: string;
    status: string;
    durationMs: number | null;
  }[];
};

const STATUS: Record<string, { label: string; variant: BadgeVariant }> = {
  running: { label: "Running", variant: "info" },
  succeeded: { label: "Succeeded", variant: "success" },
  failed: { label: "Failed", variant: "danger" },
  needs_review: { label: "Needs review", variant: "warning" },
  cancelled: { label: "Cancelled", variant: "neutral" },
};

const STEP_ICON = {
  succeeded: CircleCheck,
  failed: CircleX,
  skipped: MinusCircle,
  running: Loader2,
} as const;

const WORKFLOW_LABEL: Record<string, string> = {
  research_qualification: "Research & qualification",
  lead_ingestion: "Lead ingestion",
  crm_sync: "CRM sync",
  email_generation: "Email generation",
  email_delivery: "Email delivery",
  appointment_scheduling: "Appointment scheduling",
};

const stepLabel = (key: string) =>
  key
    .replace(/_/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase())
    .replace(/\b(ai|crm)\b/gi, (w) => w.toUpperCase());

const timeFmt = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });

export function ExecutionList({ executions }: { executions: ExecutionItem[] }) {
  if (!executions.length) {
    return (
      <p className="text-sm text-muted-foreground">No automation has run for this lead yet.</p>
    );
  }
  return (
    <ul className="grid gap-4">
      {executions.map((e) => {
        const status = STATUS[e.status] ?? { label: e.status, variant: "neutral" as const };
        return (
          <li key={e.id} className="grid gap-2" data-execution={e.status}>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">
                {WORKFLOW_LABEL[e.workflowKey] ?? stepLabel(e.workflowKey)}
              </span>
              <Badge variant={status.variant} dot>
                {status.label}
              </Badge>
              {e.isSimulated ? <Badge variant="simulated">Simulated</Badge> : null}
              {e.trigger === "retry" ? <Badge variant="outline">Retry</Badge> : null}
              <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                {timeFmt.format(new Date(e.startedAt))}
                {e.durationMs !== null ? ` · ${(e.durationMs / 1000).toFixed(1)} s` : ""}
              </span>
            </div>
            {e.error ? <p className="text-xs text-danger-strong">{e.error}</p> : null}
            <ol className="grid gap-1 border-l border-border pl-3">
              {e.events.map((ev) => {
                const Icon = STEP_ICON[ev.status as keyof typeof STEP_ICON] ?? CircleDashed;
                return (
                  <li key={ev.sequence} className="flex items-center gap-2 text-xs">
                    <Icon
                      aria-hidden
                      className={cn(
                        "size-3.5 shrink-0",
                        ev.status === "succeeded" && "text-success",
                        ev.status === "failed" && "text-danger",
                        ev.status === "skipped" && "text-muted-foreground",
                      )}
                    />
                    <span>{stepLabel(ev.stepKey)}</span>
                    <span className="sr-only">{ev.status}</span>
                    <span className="ml-auto text-muted-foreground tabular-nums">
                      {ev.status === "skipped"
                        ? "skipped"
                        : ev.durationMs !== null
                          ? `${ev.durationMs} ms`
                          : ""}
                    </span>
                  </li>
                );
              })}
            </ol>
          </li>
        );
      })}
    </ul>
  );
}
