import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { logger } from "@/lib/logger";
import type { DbClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database.types";
import { ExecutionRecorder } from "@/services/jobs/execution";
import type { Job, JobDeps } from "@/services/jobs/types";
import { completeJob, failJob } from "@/services/jobs/worker";
import {
  aiQualificationStep,
  computeScoreStep,
  loadLeadStep,
  prepareQualification,
  qualificationFailure,
  qualificationOutcome,
  qualificationTrigger,
  queueFollowUps,
  researchStep,
  saveAssessmentStep,
  type PreparedInput,
  type QualificationAssessment,
  type QualifyResult,
  type QualifyRun,
} from "./steps";

/**
 * Workflow B run by n8n one step per call (D115).
 *
 *   start  (HMAC-signed by n8n)  → claims the job for this n8n execution,
 *                                  opens the execution, returns a run token
 *   step   (Bearer run token)    → load_lead, company_research,
 *                                  ai_qualification, compute_score, save_assessment
 *   report_failure (run token)   → n8n gave up on a step the app never answered
 *
 * n8n chooses the order; the app decides whether it is valid. Each step checks
 * that the job is still locked to this n8n execution (the lease) and renews it,
 * runs one step at a time, refuses a step whose inputs don't exist yet, and
 * answers a repeated step with its first answer, so a retry never calls the AI
 * twice. What steps produce stays in `n8n_step_runs`; n8n only sees ids,
 * statuses and the score. The run ends (and its token stops working) when the
 * assessment is saved or the run fails.
 */

export const N8N_QUALIFY_STEPS = [
  "load_lead",
  "company_research",
  "ai_qualification",
  "compute_score",
  "save_assessment",
] as const;
export type N8nQualifyStep = (typeof N8N_QUALIFY_STEPS)[number];

export type StepAnswer = { status: number; body: Record<string, unknown> };

type StepState = {
  input?: PreparedInput;
  aiResult?: QualifyResult;
  assessment?: QualificationAssessment;
};

type RunRow = {
  execution_id: string;
  workspace_id: string;
  job_id: string;
  n8n_execution_id: string;
  results: Json;
  state: Json;
};

const RUN_COLUMNS = "execution_id, workspace_id, job_id, n8n_execution_id, results, state";

const ownerOf = (n8nExecutionId: string) => `n8n:${n8nExecutionId}`;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");

/** The inputs a step needs, by name; null when it can run. */
function missingFor(step: N8nQualifyStep, state: StepState): string | null {
  switch (step) {
    case "load_lead":
      return null;
    case "company_research":
      if (state.aiResult) return "company_research must run before ai_qualification";
      return state.input ? null : "load_lead";
    case "ai_qualification":
      return state.input ? null : "load_lead";
    case "compute_score":
      return state.aiResult ? null : "ai_qualification";
    case "save_assessment":
      return state.assessment ? null : "compute_score";
  }
}

/**
 * start: claims a queued qualification job for this n8n execution and opens
 * its execution. A retried start of the same n8n execution gets a fresh token
 * for the same run. Called only after the request's HMAC signature checked out.
 */
export async function startStepRun(
  db: DbClient,
  req: { jobId: string; n8nExecutionId: string },
  deps: JobDeps = {},
): Promise<StepAnswer> {
  const owner = ownerOf(req.n8nExecutionId);
  const { data: job, error } = await db
    .from("automation_jobs")
    .select("id, type, status, locked_by")
    .eq("id", req.jobId)
    .maybeSingle();
  if (error) throw error;
  if (!job) return { status: 404, body: { error: "not_found" } };
  if (job.type !== "lead.qualify") {
    return {
      status: 422,
      body: { error: "not_stepwise", message: "Only lead.qualify runs step by step." },
    };
  }

  const { data: claimedRows, error: claimError } = await db.rpc("claim_job", {
    p_job_id: req.jobId,
    p_worker: owner,
  });
  if (claimError) throw claimError;
  const claimed = claimedRows?.[0];

  if (!claimed) {
    // Same n8n execution asking again (its first answer was lost): new token, same run.
    if (job.status === "running" && job.locked_by === owner) {
      const token = newToken();
      const { data: rows, error: rotateError } = await db
        .from("n8n_step_runs")
        .update({ token_hash: hashToken(token), updated_at: new Date().toISOString() })
        .eq("job_id", req.jobId)
        .eq("n8n_execution_id", req.n8nExecutionId)
        .select("execution_id");
      if (rotateError) throw rotateError;
      if (rows.length) return { status: 200, body: { run_token: token, resumed: true } };
    }
    return {
      status: 409,
      body: {
        error: "not_queued",
        message: "The job is not queued (already running, finished or waiting to retry).",
        job_status: job.status,
      },
    };
  }

  // Leftovers of earlier n8n runs of this job (n8n stopped and the lock expired).
  await closeLeftovers(db, claimed);

  let prepared: Awaited<ReturnType<typeof prepareQualification>>;
  try {
    prepared = await prepareQualification(db, claimed, deps);
  } catch (err) {
    const jobStatus = await failJob(db, claimed, qualificationFailure(err).error);
    return { status: 422, body: { error: "step_failed", step: "start", job_status: jobStatus } };
  }

  const exec = await ExecutionRecorder.start(db, {
    workspaceId: claimed.workspace_id,
    workflowKey: "research_qualification",
    trigger: qualificationTrigger(claimed),
    jobId: claimed.id,
    leadId: prepared.leadId,
    correlationId: claimed.correlation_id,
    isSimulated: prepared.provider.simulated,
    driver: "n8n",
    n8nExecutionId: req.n8nExecutionId,
  });
  const token = newToken();
  const { error: insertError } = await db.from("n8n_step_runs").insert({
    execution_id: exec.id,
    workspace_id: claimed.workspace_id,
    job_id: claimed.id,
    n8n_execution_id: req.n8nExecutionId,
    token_hash: hashToken(token),
  });
  if (insertError) {
    await exec.finish("failed", "Could not open the step-by-step run.");
    const jobStatus = await failJob(db, claimed, insertError);
    return { status: 500, body: { error: "internal_error", job_status: jobStatus } };
  }
  logger.info("n8n_steps.started", { jobId: claimed.id, executionId: exec.id });
  return { status: 200, body: { run_token: token, steps: N8N_QUALIFY_STEPS } };
}

/** One step of a run, authorized by the run token from `start`. */
export async function runStep(
  db: DbClient,
  req: { token: string; step: N8nQualifyStep },
  deps: JobDeps = {},
): Promise<StepAnswer> {
  const run = await findRun(db, req.token);
  if (!run) return { status: 401, body: { error: "unknown_run" } };

  const replay = (run.results as Record<string, Record<string, unknown>> | null)?.[req.step];
  if (replay) return { status: 200, body: { ...replay, replayed: true } };

  const job = await leasedJob(db, run);
  if (!job) return LEASE_LOST;
  if (!(await takeTurn(db, run, req.step))) return BUSY;

  let exec: ExecutionRecorder | undefined;
  try {
    if (!(await renewLease(db, run))) {
      await endTurn(db, run);
      return LEASE_LOST;
    }
    const state = (run.state ?? {}) as StepState;
    const missing = missingFor(req.step, state);
    if (missing) {
      await endTurn(db, run);
      return {
        status: 409,
        body: { error: "out_of_order", step: req.step, needs: missing },
      };
    }

    const prepared = await prepareQualification(db, job, deps);
    exec = await ExecutionRecorder.resume(db, run.workspace_id, run.execution_id);
    const qrun: QualifyRun = { db, job, exec, ...prepared };

    let answer: Record<string, unknown>;
    let next: StepState = state;
    switch (req.step) {
      case "load_lead": {
        const input = await loadLeadStep(qrun);
        next = { ...state, input };
        answer = { company: !!input.company, research_sources: input.research.length };
        break;
      }
      case "company_research": {
        const r = await researchStep(qrun, state.input!);
        next = { ...state, input: r.input };
        answer = { research: r.status, research_sources: r.input.research.length };
        break;
      }
      case "ai_qualification": {
        const aiResult = await aiQualificationStep(qrun, state.input!);
        next = { ...state, aiResult };
        answer = { model: aiResult.model, simulated: aiResult.simulated };
        break;
      }
      case "compute_score": {
        const assessment = await computeScoreStep(qrun, state.aiResult!, state.input!);
        next = { ...state, assessment };
        answer = scoreOf(assessment);
        break;
      }
      case "save_assessment": {
        const assessment = state.assessment!;
        await saveAssessmentStep(qrun, assessment, state.aiResult!);
        await exec.finish(assessment.needsReview ? "needs_review" : "succeeded");
        const followUps = await queueFollowUps(qrun, assessment);
        await endRun(db, run);
        const jobStatus = await completeJob(db, job, qualificationOutcome(assessment, followUps));
        return {
          status: 200,
          body: {
            step: req.step,
            ...scoreOf(assessment),
            crm_sync_queued: followUps.length > 0,
            job_status: jobStatus,
          },
        };
      }
    }

    const body = { step: req.step, ...answer };
    const { error } = await db
      .from("n8n_step_runs")
      .update({
        state: next as { [key: string]: Json },
        results: { ...(run.results as Record<string, Json>), [req.step]: body } as {
          [key: string]: Json;
        },
        busy_step: null,
        updated_at: new Date().toISOString(),
      })
      .eq("execution_id", run.execution_id);
    if (error) throw error;
    return { status: 200, body };
  } catch (error) {
    const failure = qualificationFailure(error);
    if (exec) await exec.finish("failed", failure.message);
    else await closeExecution(db, run, failure.message);
    await endRun(db, run);
    const jobStatus = await failJob(db, job, failure.error);
    return {
      status: 422,
      body: {
        error: "step_failed",
        step: req.step,
        message: failure.message,
        job_status: jobStatus,
      },
    };
  }
}

/**
 * n8n gave up on a step the app never answered (timeouts, network). Ends the
 * run and lets the retry policy decide. Harmless when there is nothing to end.
 */
export async function reportStepFailure(
  db: DbClient,
  req: { token: string; failedNode: string | null },
): Promise<StepAnswer> {
  const run = await findRun(db, req.token);
  if (!run) return { status: 200, body: { status: "nothing_to_do" } };
  const job = await leasedJob(db, run);
  if (!job) {
    await endRun(db, run);
    return { status: 200, body: { status: "nothing_to_do" } };
  }
  // A step still running will finish; if n8n has moved on, the lease runs out.
  if (!(await takeTurn(db, run, "report_failure"))) return BUSY;

  const where = req.failedNode ? `"${req.failedNode}"` : "a step";
  const message = `n8n stopped at ${where} before LeadPilot answered.`;
  await closeExecution(db, run, message);
  await endRun(db, run);
  const jobStatus = await failJob(db, job, new Error(message));
  return { status: 200, body: { status: "reported", job_status: jobStatus } };
}

const LEASE_LOST: StepAnswer = {
  status: 409,
  body: {
    error: "lease_lost",
    message: "This run no longer holds the job (it finished, failed or its lock expired).",
  },
};
const BUSY: StepAnswer = {
  status: 409,
  body: { error: "busy", message: "Another step of this run is still running. Retry shortly." },
};

const scoreOf = (a: QualificationAssessment) => ({
  total: a.total,
  label: a.label,
  needs_review: a.needsReview,
});

async function findRun(db: DbClient, token: string): Promise<RunRow | null> {
  const { data, error } = await db
    .from("n8n_step_runs")
    .select(RUN_COLUMNS)
    .eq("token_hash", hashToken(token))
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** The run's job, if it is still running and locked to this n8n execution. */
async function leasedJob(db: DbClient, run: RunRow): Promise<Job | null> {
  const { data, error } = await db
    .from("automation_jobs")
    .select("*")
    .eq("id", run.job_id)
    .eq("status", "running")
    .eq("locked_by", ownerOf(run.n8n_execution_id))
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** Keeps the job's lock fresh, so the stale-lock sweep leaves this run alone. */
async function renewLease(db: DbClient, run: RunRow): Promise<boolean> {
  const { data, error } = await db
    .from("automation_jobs")
    .update({ locked_at: new Date().toISOString() })
    .eq("id", run.job_id)
    .eq("status", "running")
    .eq("locked_by", ownerOf(run.n8n_execution_id))
    .select("id");
  if (error) throw error;
  return data.length > 0;
}

/** One step at a time per run: true if this call may go ahead. */
async function takeTurn(db: DbClient, run: RunRow, step: string): Promise<boolean> {
  const { data, error } = await db
    .from("n8n_step_runs")
    .update({ busy_step: step, updated_at: new Date().toISOString() })
    .eq("execution_id", run.execution_id)
    .is("busy_step", null)
    .select("execution_id");
  if (error) throw error;
  return data.length > 0;
}

async function endTurn(db: DbClient, run: RunRow) {
  const { error } = await db
    .from("n8n_step_runs")
    .update({ busy_step: null })
    .eq("execution_id", run.execution_id);
  if (error) logger.error("n8n_steps.end_turn_failed", { code: error.code });
}

/** Ends the run: its state is deleted and its token stops working. */
async function endRun(db: DbClient, run: RunRow) {
  const { error } = await db.from("n8n_step_runs").delete().eq("execution_id", run.execution_id);
  if (error) logger.error("n8n_steps.end_failed", { code: error.code });
}

async function closeExecution(db: DbClient, run: RunRow, message: string) {
  try {
    const exec = await ExecutionRecorder.resume(db, run.workspace_id, run.execution_id);
    await exec.finish("failed", message);
  } catch (error) {
    logger.error("n8n_steps.close_failed", {
      message: error instanceof Error ? error.message : "unknown",
    });
  }
}

/** Removes runs of this job that earlier n8n executions left behind. */
async function closeLeftovers(db: DbClient, job: Job) {
  const { data, error } = await db
    .from("n8n_step_runs")
    .delete()
    .eq("job_id", job.id)
    .select("execution_id");
  if (error) {
    logger.error("n8n_steps.leftovers_failed", { code: error.code });
    return;
  }
  if (!data.length) return;
  const { error: execError } = await db
    .from("workflow_executions")
    .update({
      status: "failed",
      error: "n8n stopped before finishing this run.",
      finished_at: new Date().toISOString(),
    })
    .in(
      "id",
      data.map((r) => r.execution_id),
    )
    .eq("status", "running");
  if (execError) logger.error("n8n_steps.leftovers_failed", { code: execError.code });
}
