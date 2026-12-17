import type { WorkflowDefinition } from "./catalog";

export type RunStatus = "running" | "succeeded" | "failed" | "needs_review" | "cancelled";

export type RunSummaryInput = { status: string; durationMs: number | null; startedAt: string };

export type RunSummary = {
  runs: number;
  succeeded: number;
  failed: number;
  needsReview: number;
  running: number;
  /** Succeeded ÷ finished runs, 0–1; null when nothing has finished. */
  successRate: number | null;
  /** Measured durations of finished runs. */
  avgMs: number | null;
  p95Ms: number | null;
  lastRun: { status: string; startedAt: string } | null;
};

const percentile = (sorted: number[], p: number) =>
  sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;

export function summarizeRuns(runs: readonly RunSummaryInput[]): RunSummary {
  const count = (s: string) => runs.filter((r) => r.status === s).length;
  const succeeded = count("succeeded");
  const failed = count("failed");
  const needsReview = count("needs_review");
  const running = count("running");
  const finished = runs.length - running;
  const durations = runs
    .filter((r) => r.status !== "running" && r.durationMs !== null)
    .map((r) => r.durationMs!)
    .sort((a, b) => a - b);
  const last = runs.reduce<RunSummaryInput | null>(
    (acc, r) => (!acc || r.startedAt > acc.startedAt ? r : acc),
    null,
  );
  return {
    runs: runs.length,
    succeeded,
    failed,
    needsReview,
    running,
    successRate: finished > 0 ? succeeded / finished : null,
    avgMs: durations.length
      ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
      : null,
    p95Ms: durations.length ? percentile(durations, 95) : null,
    lastRun: last ? { status: last.status, startedAt: last.startedAt } : null,
  };
}

export type RunEvent = {
  stepKey: string;
  status: string;
  durationMs: number | null;
};

export type StepStats = { runs: number; failures: number; avgMs: number | null };

/** Per recorded step: how often it ran, failed, and its average measured duration. */
export function stepStats(
  workflow: WorkflowDefinition,
  executions: readonly { events: readonly RunEvent[] }[],
): Record<string, StepStats> {
  const out: Record<string, StepStats> = {};
  for (const node of workflow.nodes.filter((n) => n.recorded)) {
    const events = executions.flatMap((e) => e.events.filter((ev) => ev.stepKey === node.id));
    const timed = events.filter((e) => e.durationMs !== null).map((e) => e.durationMs!);
    out[node.id] = {
      runs: events.length,
      failures: events.filter((e) => e.status === "failed").length,
      avgMs: timed.length ? Math.round(timed.reduce((a, b) => a + b, 0) / timed.length) : null,
    };
  }
  return out;
}

export type NodeRunState =
  | { kind: "not_recorded" }
  | { kind: "not_reached" }
  | { kind: "step"; status: string; durationMs: number | null; error: string | null };

/** What each node did in one run. Recorded steps missing from the run were not reached. */
export function nodeStates(
  workflow: WorkflowDefinition,
  run: { events: readonly (RunEvent & { error?: string | null })[] } | null,
): Record<string, NodeRunState> {
  const out: Record<string, NodeRunState> = {};
  for (const node of workflow.nodes) {
    if (!node.recorded) {
      out[node.id] = { kind: "not_recorded" };
      continue;
    }
    const event = run?.events.find((e) => e.stepKey === node.id);
    out[node.id] = event
      ? {
          kind: "step",
          status: event.status,
          durationMs: event.durationMs,
          error: event.error ?? null,
        }
      : { kind: "not_reached" };
  }
  return out;
}

export function formatDuration(ms: number | null): string {
  if (ms === null) return "—";
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
  const m = Math.floor(ms / 60_000);
  const s = Math.round((ms % 60_000) / 1000);
  return s ? `${m} min ${s} s` : `${m} min`;
}
