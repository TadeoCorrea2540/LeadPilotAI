import "server-only";
import type { Ctx } from "@/lib/auth/session";
import { AppError, toAppError } from "@/lib/db/errors";
import {
  WORKFLOWS,
  workflowOf,
  type WorkflowDefinition,
  type WorkflowKey,
} from "@/lib/workflows/catalog";
import { stepStats, summarizeRuns, type RunSummary, type StepStats } from "@/lib/workflows/stats";
import type { Json } from "@/types/database.types";

/** Stats cover this window; the history lists the most recent runs. */
export const STATS_WINDOW_DAYS = 30;
const HISTORY_LIMIT = 50;

export type WorkflowOverviewItem = {
  workflow: WorkflowDefinition;
  summary: RunSummary;
  simulatedRuns: number;
};

const windowStart = () => new Date(Date.now() - STATS_WINDOW_DAYS * 86_400_000).toISOString();

export async function getWorkflowOverview(ctx: Ctx): Promise<WorkflowOverviewItem[]> {
  const { data, error } = await ctx.supabase
    .from("workflow_executions")
    .select("workflow_key, status, duration_ms, started_at, is_simulated")
    .eq("workspace_id", ctx.workspace.id)
    .gte("started_at", windowStart())
    .order("started_at", { ascending: false })
    .limit(5000);
  if (error) throw toAppError(error);
  const rows = data ?? [];
  return WORKFLOWS.map((workflow) => {
    const runs = rows.filter((r) => r.workflow_key === workflow.key);
    return {
      workflow,
      summary: summarizeRuns(
        runs.map((r) => ({ status: r.status, durationMs: r.duration_ms, startedAt: r.started_at })),
      ),
      simulatedRuns: runs.filter((r) => r.is_simulated).length,
    };
  });
}

export type RunStep = {
  sequence: number;
  stepKey: string;
  stepType: string;
  status: string;
  startedAt: string;
  durationMs: number | null;
  error: string | null;
  /** Non-secret facts the step recorded, limited to known keys. */
  facts: { label: string; value: string }[];
};

export type WorkflowRun = {
  id: string;
  status: string;
  trigger: string;
  driver: string;
  isSimulated: boolean;
  error: string | null;
  startedAt: string;
  durationMs: number | null;
  lead: { id: string; name: string } | null;
  events: RunStep[];
};

export type WorkflowDetail = {
  workflow: WorkflowDefinition;
  summary: RunSummary;
  steps: Record<string, StepStats>;
  runs: WorkflowRun[];
  selected: WorkflowRun | null;
};

/** Detail keys the handlers record that are safe and useful to show. */
const FACT_LABELS: Record<string, string> = {
  provider: "Provider",
  model: "Model",
  promptVersion: "Prompt",
  simulated: "Simulated",
  latencyMs: "Model latency (ms)",
  errorCode: "Error code",
  total: "Score total",
  label: "Label",
  needsReview: "Needs review",
  sources: "Sources",
  researchSources: "Research sources",
  tone: "Tone",
  flags: "Flags",
  blocking: "Blocking flags",
  version: "Version",
  outcomeUnknown: "Outcome unknown",
  reason: "Reason",
};

function factsOf(detail: Json): { error: string | null; facts: RunStep["facts"] } {
  if (!detail || typeof detail !== "object" || Array.isArray(detail)) {
    return { error: null, facts: [] };
  }
  const error = typeof detail.error === "string" ? detail.error : null;
  const facts = Object.entries(FACT_LABELS).flatMap(([key, label]) => {
    const value = detail[key];
    if (value === undefined || value === null || typeof value === "object") return [];
    return [{ label, value: typeof value === "boolean" ? (value ? "Yes" : "No") : String(value) }];
  });
  return { error, facts };
}

const RUN_SELECT =
  "id, status, trigger, driver, is_simulated, error, started_at, duration_ms, lead_id, leads(full_name), execution_events(sequence, step_key, step_type, status, started_at, duration_ms, detail)";

type RunRow = {
  id: string;
  status: string;
  trigger: string;
  driver: string;
  is_simulated: boolean;
  error: string | null;
  started_at: string;
  duration_ms: number | null;
  lead_id: string | null;
  leads: { full_name: string } | null;
  execution_events: {
    sequence: number;
    step_key: string;
    step_type: string;
    status: string;
    started_at: string;
    duration_ms: number | null;
    detail: Json;
  }[];
};

function toRun(r: RunRow): WorkflowRun {
  return {
    id: r.id,
    status: r.status,
    trigger: r.trigger,
    driver: r.driver,
    isSimulated: r.is_simulated,
    error: r.error,
    startedAt: r.started_at,
    durationMs: r.duration_ms,
    lead: r.lead_id && r.leads ? { id: r.lead_id, name: r.leads.full_name } : null,
    events: [...(r.execution_events ?? [])]
      .sort((a, b) => a.sequence - b.sequence)
      .map((e) => ({
        sequence: e.sequence,
        stepKey: e.step_key,
        stepType: e.step_type,
        status: e.status,
        startedAt: e.started_at,
        durationMs: e.duration_ms,
        ...factsOf(e.detail),
      })),
  };
}

export async function getWorkflowDetail(
  ctx: Ctx,
  key: WorkflowKey,
  runId: string | null,
): Promise<WorkflowDetail> {
  const workflow = workflowOf(key);
  if (!workflow) throw new AppError("not_found", "Unknown workflow.");
  const ws = ctx.workspace.id;

  const [window, recent] = await Promise.all([
    ctx.supabase
      .from("workflow_executions")
      .select("status, duration_ms, started_at")
      .eq("workspace_id", ws)
      .eq("workflow_key", key)
      .gte("started_at", windowStart())
      .limit(5000),
    ctx.supabase
      .from("workflow_executions")
      .select(RUN_SELECT)
      .eq("workspace_id", ws)
      .eq("workflow_key", key)
      .order("started_at", { ascending: false })
      // Seeded runs can share a start time: a tie-breaker keeps the list stable between requests.
      .order("id", { ascending: false })
      .limit(HISTORY_LIMIT),
  ]);
  if (window.error) throw toAppError(window.error);
  if (recent.error) throw toAppError(recent.error);
  const runs = ((recent.data ?? []) as unknown as RunRow[]).map(toRun);

  let selected = runId ? (runs.find((r) => r.id === runId) ?? null) : (runs[0] ?? null);
  if (runId && !selected) {
    // An older run, linked from a lead page: load it on its own.
    const { data, error } = await ctx.supabase
      .from("workflow_executions")
      .select(RUN_SELECT)
      .eq("workspace_id", ws)
      .eq("workflow_key", key)
      .eq("id", runId)
      .maybeSingle();
    if (error) throw toAppError(error);
    selected = data ? toRun(data as unknown as RunRow) : null;
  }

  return {
    workflow,
    summary: summarizeRuns(
      (window.data ?? []).map((r) => ({
        status: r.status,
        durationMs: r.duration_ms,
        startedAt: r.started_at,
      })),
    ),
    steps: stepStats(workflow, runs),
    runs,
    selected,
  };
}
