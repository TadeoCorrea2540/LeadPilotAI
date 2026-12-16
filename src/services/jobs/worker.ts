import "server-only";
import { randomUUID } from "node:crypto";
import { AiError } from "@/lib/ai/errors";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { DbClient } from "@/lib/supabase/server";
import { qualifyLeadHandler } from "@/services/qualification/handler";
import { PermanentJobError, type Job, type JobDeps, type JobHandler } from "./types";

const HANDLERS: Record<string, JobHandler> = {
  "lead.qualify": qualifyLeadHandler,
};

/** Exponential backoff for transient failures: 60s, 120s, 240s, … capped at 1h. */
export function retryDelaySeconds(attempt: number): number {
  return Math.min(3600, 2 ** attempt * 30);
}

const WORKER_ID = `inline-${randomUUID().slice(0, 8)}`;

async function notifyCreator(db: DbClient, job: Job, title: string, body: string) {
  if (!job.created_by) return;
  const { error } = await db.from("notifications").insert({
    workspace_id: job.workspace_id,
    user_id: job.created_by,
    type: "job.failed",
    title,
    body: body.slice(0, 1000),
    link: job.lead_id ? `/app/leads/${job.lead_id}` : "/app/activity",
  });
  if (error) logger.error("notification.insert_failed", { code: error.code });
}

async function flagLead(db: DbClient, job: Job) {
  if (!job.lead_id) return;
  const { error } = await db.rpc("flag_lead_for_review", { p_lead_id: job.lead_id });
  if (error) logger.error("job.flag_lead_failed", { code: error.code, jobId: job.id });
}

/** Runs a claimed job and settles its status. Never throws. */
async function execute(db: DbClient, job: Job, deps: JobDeps): Promise<Job["status"]> {
  const handler = HANDLERS[job.type];
  const settle = async (patch: Partial<Job>) => {
    const { error } = await db
      .from("automation_jobs")
      .update({ ...patch, locked_at: null, locked_by: null })
      .eq("id", job.id);
    if (error) logger.error("job.settle_failed", { code: error.code, jobId: job.id });
  };

  if (!handler) {
    await settle({
      status: "failed",
      last_error: `Unknown job type ${job.type}`,
      finished_at: new Date().toISOString(),
    });
    return "failed";
  }

  try {
    const outcome = await handler(db, job, deps);
    await settle({ status: "succeeded", last_error: null, finished_at: new Date().toISOString() });
    logger.info("job.succeeded", { jobId: job.id, type: job.type, outcome: outcome.status });
    return "succeeded";
  } catch (error) {
    const permanent = error instanceof PermanentJobError;
    const transient = !permanent && (error instanceof AiError ? error.transient : true);
    const message = (error instanceof Error ? error.message : "Job failed").slice(0, 1000);
    logger.warn("job.failed", { jobId: job.id, type: job.type, attempt: job.attempts, transient });

    if (transient && job.attempts < job.max_attempts) {
      await settle({
        status: "queued",
        last_error: message,
        next_run_at: new Date(Date.now() + retryDelaySeconds(job.attempts) * 1000).toISOString(),
      });
      return "queued";
    }
    const status = transient ? "dead" : "failed";
    await settle({ status, last_error: message, finished_at: new Date().toISOString() });
    if (!permanent || error.flagLead) await flagLead(db, job);
    await notifyCreator(
      db,
      job,
      "Lead qualification needs review",
      transient
        ? `Qualification failed ${job.attempts} times and was stopped: ${message}`
        : `Qualification could not complete: ${message}`,
    );
    return status;
  }
}

/** Claims and runs one specific job (inline driver, right after enqueue). */
export async function runJob(jobId: string, deps: JobDeps = {}): Promise<Job["status"] | null> {
  const db = createSupabaseAdminClient();
  const { data, error } = await db.rpc("claim_job", { p_job_id: jobId, p_worker: WORKER_ID });
  if (error) {
    logger.error("job.claim_failed", { code: error.code, jobId });
    return null;
  }
  const job = data?.[0];
  if (!job) return null; // already taken, not due, or finished
  return execute(db, job, deps);
}

/** Cron sweep: requeue stale locks, then run due jobs up to `limit`. */
export async function runDueJobs(limit = 10, deps: JobDeps = {}) {
  const db = createSupabaseAdminClient();
  const { data: released, error: relError } = await db.rpc("release_stale_jobs", {
    p_older_than_seconds: 600,
  });
  if (relError) logger.error("job.release_failed", { code: relError.code });
  const results: Record<string, number> = {};
  for (let i = 0; i < limit; i++) {
    const { data, error } = await db.rpc("claim_next_job", {
      p_worker: WORKER_ID,
      p_types: Object.keys(HANDLERS),
    });
    if (error) {
      logger.error("job.claim_failed", { code: error.code });
      break;
    }
    const job = data?.[0];
    if (!job) break;
    const status = await execute(db, job, deps);
    results[status] = (results[status] ?? 0) + 1;
  }
  return { released: released ?? 0, ...results };
}
