import "server-only";
import { randomUUID } from "node:crypto";
import { decideAfterFailure } from "@/lib/jobs/retry-policy";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { DbClient } from "@/lib/supabase/server";
import {
  cancelEventHandler,
  createEventHandler,
  moveEventHandler,
} from "@/services/calendar/handlers";
import { crmSyncHandler } from "@/services/crm/sync";
import { generateDraftHandler, sendEmailHandler } from "@/services/email/handlers";
import { gmailIngestHandler } from "@/services/ingestion/gmail";
import { integrationTestHandler } from "@/services/integrations/integrations";
import { qualifyLeadHandler } from "@/services/qualification/handler";
import { recoverySweepHandler } from "@/services/recovery/recovery";
import {
  PermanentJobError,
  type Job,
  type JobDeps,
  type JobHandler,
  type JobOutcome,
} from "./types";

type HandlerSpec = {
  run: JobHandler;
  /** Human name used in failure notifications. */
  label: string;
  /** Mark the job's lead needs_review when the job ultimately fails. */
  flagLeadOnFailure: boolean;
  link: (job: Job) => string;
};

const leadLink = (job: Job) => (job.lead_id ? `/app/leads/${job.lead_id}` : "/app/activity");
const draftLink = (job: Job) => {
  const draftId = (job.payload as { draftId?: unknown } | null)?.draftId;
  return typeof draftId === "string" ? `/app/email?draft=${draftId}` : leadLink(job);
};

const HANDLERS: Record<string, HandlerSpec> = {
  "lead.qualify": {
    run: qualifyLeadHandler,
    label: "Lead qualification",
    flagLeadOnFailure: true,
    link: leadLink,
  },
  "ai.email_draft": {
    run: generateDraftHandler,
    label: "Email draft",
    flagLeadOnFailure: false,
    link: leadLink,
  },
  "email.send": {
    run: sendEmailHandler,
    label: "Email send",
    flagLeadOnFailure: false,
    link: draftLink,
  },
  // Safe to retry: the contact is found by email, so a repeat updates it.
  "crm.sync": {
    run: crmSyncHandler,
    label: "HubSpot sync",
    flagLeadOnFailure: false,
    link: leadLink,
  },
  // Creating an event is not idempotent: never retried (unclear → needs_review).
  "calendar.create": {
    run: createEventHandler,
    label: "Meeting booking",
    flagLeadOnFailure: false,
    link: leadLink,
  },
  "calendar.update": {
    run: moveEventHandler,
    label: "Meeting reschedule",
    flagLeadOnFailure: false,
    link: leadLink,
  },
  "calendar.cancel": {
    run: cancelEventHandler,
    label: "Meeting cancellation",
    flagLeadOnFailure: false,
    link: leadLink,
  }, // Safe to retry: messages are recorded by id, so a repeat skips them.
  "gmail.ingest": {
    run: gmailIngestHandler,
    label: "Inbox check",
    flagLeadOnFailure: false,
    link: () => "/app/leads/import",
  },
  // Read-only, but a person asked for it: one attempt, the result is shown.
  "integration.test": {
    run: integrationTestHandler,
    label: "Connection test",
    flagLeadOnFailure: false,
    link: () => "/app/integrations",
  },
  // Workflow G: one recovery pass over a workspace's new failures.
  "recovery.sweep": {
    run: recoverySweepHandler,
    label: "Error recovery",
    flagLeadOnFailure: false,
    link: () => "/app/workflows/error_recovery",
  },
};

/** Every job type the worker runs. */
export const JOB_TYPES = Object.keys(HANDLERS);

const WORKER_ID = `inline-${randomUUID().slice(0, 8)}`;

async function notifyCreator(
  db: DbClient,
  job: Job,
  type: string,
  note: { title: string; body: string; link: string },
) {
  if (!job.created_by) return;
  const { error } = await db.from("notifications").insert({
    workspace_id: job.workspace_id,
    user_id: job.created_by,
    type,
    title: note.title.slice(0, 200),
    body: note.body.slice(0, 1000),
    link: note.link,
  });
  if (error) logger.error("notification.insert_failed", { code: error.code });
}

async function flagLead(db: DbClient, job: Job) {
  if (!job.lead_id) return;
  const { error } = await db.rpc("flag_lead_for_review", { p_lead_id: job.lead_id });
  if (error) logger.error("job.flag_lead_failed", { code: error.code, jobId: job.id });
}

async function settle(db: DbClient, job: Job, patch: Partial<Job>) {
  const { error } = await db
    .from("automation_jobs")
    .update({ ...patch, locked_at: null, locked_by: null })
    .eq("id", job.id);
  if (error) logger.error("job.settle_failed", { code: error.code, jobId: job.id });
}

/**
 * Settles a job whose work finished: stores its status, tells whoever started
 * it when the outcome asks for that, and starts the jobs it queued. Used by
 * the worker and by n8n's step-by-step runs. Never throws.
 */
export async function completeJob(
  db: DbClient,
  job: Job,
  outcome: JobOutcome,
): Promise<Job["status"]> {
  const spec = HANDLERS[job.type];
  await settle(db, job, {
    status: outcome.status,
    last_error: outcome.status === "needs_review" ? (outcome.summary ?? null) : null,
    finished_at: new Date().toISOString(),
  });
  if (outcome.notify) {
    await notifyCreator(db, job, `job.${outcome.status}`, {
      link: (spec?.link ?? leadLink)(job),
      ...outcome.notify,
    });
  }
  logger.info("job.finished", { jobId: job.id, type: job.type, status: outcome.status });
  await startFollowUps(outcome.followUpJobIds);
  return outcome.status;
}

/**
 * Settles a job whose work failed. Retries are decided by the shared policy:
 * transient failures of idempotent job types only (never sends or bookings),
 * with jittered backoff. Otherwise the job fails (or is stopped), its lead is
 * flagged where that applies, and whoever started it is told. Never throws.
 */
export async function failJob(db: DbClient, job: Job, error: unknown): Promise<Job["status"]> {
  const spec = HANDLERS[job.type];
  const label = spec?.label ?? job.type;
  const permanent = error instanceof PermanentJobError;
  const decision = decideAfterFailure({
    type: job.type,
    error,
    attempts: job.attempts,
    maxAttempts: job.max_attempts,
  });
  const message = (error instanceof Error ? error.message : "Job failed").slice(0, 1000);
  logger.warn("job.failed", {
    jobId: job.id,
    type: job.type,
    attempt: job.attempts,
    decision: decision.action,
    reason: decision.reason,
  });

  if (decision.action === "retry") {
    await settle(db, job, {
      status: "queued",
      last_error: message,
      next_run_at: new Date(Date.now() + decision.delaySeconds * 1000).toISOString(),
    });
    return "queued";
  }
  const status = decision.action;
  await settle(db, job, { status, last_error: message, finished_at: new Date().toISOString() });
  if (spec?.flagLeadOnFailure && (!permanent || error.flagLead)) await flagLead(db, job);
  await notifyCreator(db, job, "job.failed", {
    title: `${label} needs review`,
    body:
      status === "dead"
        ? `${label} failed ${job.attempts} times and was stopped: ${message}`
        : `${label} could not complete: ${message}`,
    link: (spec?.link ?? leadLink)(job),
  });
  return status;
}

/** Runs a claimed job and settles its status. Never throws. */
async function execute(db: DbClient, job: Job, deps: JobDeps): Promise<Job["status"]> {
  const spec = HANDLERS[job.type];
  if (!spec) {
    await settle(db, job, {
      status: "failed",
      last_error: `Unknown job type ${job.type}`,
      finished_at: new Date().toISOString(),
    });
    return "failed";
  }
  let outcome: JobOutcome;
  try {
    outcome = await spec.run(db, job, deps);
  } catch (error) {
    return failJob(db, job, error);
  }
  return completeJob(db, job, outcome);
}

/**
 * Starts jobs a handler queued (n8n hand-off or inline, like any new job).
 * Imported lazily: dispatch imports this module. Never throws; anything not
 * started stays queued for the cron sweep.
 */
async function startFollowUps(jobIds: string[] | undefined) {
  if (!jobIds?.length) return;
  const { dispatchJob } = await import("./dispatch");
  for (const id of jobIds) {
    try {
      await dispatchJob(id);
    } catch (error) {
      logger.error("job.follow_up_failed", {
        jobId: id,
        message: error instanceof Error ? error.message : "unknown",
      });
    }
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
