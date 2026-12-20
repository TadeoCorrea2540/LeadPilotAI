import "server-only";
import type { Ctx } from "@/lib/auth/session";
import { AppError, toAppError } from "@/lib/db/errors";
import { MANUALLY_RETRYABLE_JOB_TYPES } from "@/lib/jobs/retry-policy";

export type RecoveryItem = {
  id: string;
  type: string;
  status: "failed" | "dead" | "needs_review";
  attempts: number;
  error: string | null;
  finishedAt: string | null;
  leadId: string | null;
  leadName: string | null;
  /** Queued again once by workflow G already. */
  autoRetried: boolean;
  manualRetries: number;
  /** Retry button: a failed job of an idempotent type. */
  canRetry: boolean;
  /** Where a person resolves what retrying can't (a send, a booking). */
  resolveHref: string | null;
  runHref: string | null;
};

const RETRYABLE = new Set<string>(MANUALLY_RETRYABLE_JOB_TYPES);

/**
 * Jobs that failed, ran out of retries or are held for a person, and that no
 * one has retried or dismissed yet (last 30 days, newest first).
 */
export async function listRecoveryQueue(ctx: Ctx, limit = 50): Promise<RecoveryItem[]> {
  const ws = ctx.workspace.id;
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { data: jobs, error } = await ctx.supabase
    .from("automation_jobs")
    .select(
      "id, type, status, attempts, last_error, finished_at, lead_id, payload, auto_retries, manual_retries",
    )
    .eq("workspace_id", ws)
    .in("status", ["failed", "dead", "needs_review"])
    .is("reviewed_at", null)
    .neq("type", "recovery.sweep")
    .gte("created_at", since)
    .order("finished_at", { ascending: false, nullsFirst: false })
    .limit(limit);
  if (error) throw toAppError(error);
  if (!jobs.length) return [];

  const leadIds = [...new Set(jobs.map((j) => j.lead_id).filter((x): x is string => !!x))];
  const [leads, runs] = await Promise.all([
    leadIds.length
      ? ctx.supabase.from("leads").select("id, full_name").eq("workspace_id", ws).in("id", leadIds)
      : Promise.resolve({ data: [], error: null }),
    ctx.supabase
      .from("workflow_executions")
      .select("id, workflow_key, job_id, started_at")
      .eq("workspace_id", ws)
      .in(
        "job_id",
        jobs.map((j) => j.id),
      )
      .order("started_at", { ascending: false }),
  ]);
  if (leads.error) throw toAppError(leads.error);
  if (runs.error) throw toAppError(runs.error);
  const leadName = new Map(leads.data!.map((l) => [l.id, l.full_name]));
  const runOf = new Map<string, string>();
  for (const r of runs.data ?? [])
    if (r.job_id && !runOf.has(r.job_id))
      runOf.set(r.job_id, `/app/workflows/${r.workflow_key}?run=${r.id}`);

  return jobs.map((j) => {
    const payload = (j.payload ?? {}) as Record<string, unknown>;
    const draftId = typeof payload.draftId === "string" ? payload.draftId : null;
    const resolveHref =
      j.type === "email.send"
        ? draftId
          ? `/app/email?draft=${draftId}`
          : "/app/email"
        : j.type === "calendar.create"
          ? "/app/calendar"
          : null;
    return {
      id: j.id,
      type: j.type,
      status: j.status as RecoveryItem["status"],
      attempts: j.attempts,
      error: j.last_error,
      finishedAt: j.finished_at,
      leadId: j.lead_id,
      leadName: j.lead_id ? (leadName.get(j.lead_id) ?? null) : null,
      autoRetried: j.auto_retries > 0,
      manualRetries: j.manual_retries,
      canRetry:
        RETRYABLE.has(j.type) &&
        (j.status === "failed" || j.status === "dead") &&
        j.manual_retries < 5 &&
        ctx.can("leads.write"),
      resolveHref,
      runHref: runOf.get(j.id) ?? null,
    };
  });
}

/** Queues a failed idempotent job again (the database refuses anything else). */
export async function retryJob(ctx: Ctx, jobId: string): Promise<string> {
  if (!ctx.can("leads.write"))
    throw new AppError("forbidden", "Your role can't retry automation jobs.");
  const { data, error } = await ctx.supabase.rpc("retry_job", { p_job_id: jobId });
  if (error?.code === "22023")
    throw new AppError(
      "invalid_state",
      "This job can't be retried: it may have reached an external service, already ran again, or was retried too often. Resolve it where it happened, or dismiss it.",
      error,
    );
  if (error) throw toAppError(error);
  return (data as { job_id: string }).job_id;
}

/** Marks a failed or held job as looked at, so it leaves the queue. */
export async function dismissJob(ctx: Ctx, jobId: string): Promise<void> {
  if (!ctx.can("leads.write"))
    throw new AppError("forbidden", "Your role can't change automation jobs.");
  const { error } = await ctx.supabase.rpc("dismiss_job", { p_job_id: jobId });
  if (error) throw toAppError(error);
}
