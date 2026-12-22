import "server-only";
import type { Json } from "@/types/database.types";
import { logger } from "@/lib/logger";
import type { DbClient } from "@/lib/supabase/server";

import type { StepType, WorkflowKey } from "@/lib/workflows/catalog";

export type { StepType, WorkflowKey };

export type ExecutionStatus = "succeeded" | "failed" | "needs_review" | "cancelled";

/**
 * Records a workflow execution and its ordered steps (execution_events). Each
 * step is timed here; a failing step is recorded as failed and rethrown.
 */
export class ExecutionRecorder {
  private sequence = 0;

  private constructor(
    private readonly db: DbClient,
    private readonly workspaceId: string,
    readonly id: string,
    /** Wall-clock start (ms), for the execution's duration. */
    private readonly startedAtMs = Date.now(),
  ) {}

  /**
   * Picks up an execution started by an earlier request (n8n running the
   * workflow one step per call): new steps continue its numbering, and its
   * duration counts from when it started.
   */
  static async resume(
    db: DbClient,
    workspaceId: string,
    executionId: string,
  ): Promise<ExecutionRecorder> {
    const [execution, last] = await Promise.all([
      db
        .from("workflow_executions")
        .select("started_at")
        .eq("workspace_id", workspaceId)
        .eq("id", executionId)
        .single(),
      db
        .from("execution_events")
        .select("sequence")
        .eq("execution_id", executionId)
        .order("sequence", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    if (execution.error) throw execution.error;
    if (last.error) throw last.error;
    const recorder = new ExecutionRecorder(
      db,
      workspaceId,
      executionId,
      new Date(execution.data.started_at).getTime(),
    );
    recorder.sequence = (last.data?.sequence ?? -1) + 1;
    return recorder;
  }

  static async start(
    db: DbClient,
    init: {
      workspaceId: string;
      workflowKey: WorkflowKey;
      trigger: "webhook" | "manual" | "schedule" | "system" | "retry";
      jobId?: string;
      leadId?: string | null;
      correlationId?: string | null;
      isSimulated: boolean;
      /** Who sequenced the run: the app's own worker (default) or n8n. */
      driver?: "inline" | "n8n";
      n8nExecutionId?: string | null;
    },
  ): Promise<ExecutionRecorder> {
    const { data, error } = await db
      .from("workflow_executions")
      .insert({
        workspace_id: init.workspaceId,
        workflow_key: init.workflowKey,
        driver: init.driver ?? "inline",
        n8n_execution_id: init.n8nExecutionId?.slice(0, 64) ?? null,
        trigger: init.trigger,
        status: "running",
        job_id: init.jobId ?? null,
        lead_id: init.leadId ?? null,
        correlation_id: init.correlationId ?? null,
        is_simulated: init.isSimulated,
      })
      .select("id")
      .single();
    if (error) throw error;
    return new ExecutionRecorder(db, init.workspaceId, data.id);
  }

  private async event(
    stepKey: string,
    stepType: StepType,
    status: "succeeded" | "failed" | "skipped",
    startedAt: Date,
    durationMs: number | null,
    detail: Record<string, unknown>,
  ) {
    const { error } = await this.db.from("execution_events").insert({
      workspace_id: this.workspaceId,
      execution_id: this.id,
      sequence: this.sequence++,
      step_key: stepKey,
      step_type: stepType,
      status,
      started_at: startedAt.toISOString(),
      duration_ms: durationMs,
      detail: detail as { [key: string]: Json },
    });
    if (error) logger.error("execution_event.insert_failed", { code: error.code, stepKey });
  }

  /** Runs one step. `detail` collects non-secret facts shown in the execution timeline. */
  async step<T>(
    stepKey: string,
    stepType: StepType,
    fn: (detail: Record<string, unknown>) => Promise<T> | T,
  ): Promise<T> {
    const detail: Record<string, unknown> = {};
    const startedAt = new Date();
    const t0 = performance.now();
    try {
      const result = await fn(detail);
      await this.event(
        stepKey,
        stepType,
        "succeeded",
        startedAt,
        Math.round(performance.now() - t0),
        detail,
      );
      return result;
    } catch (error) {
      await this.event(stepKey, stepType, "failed", startedAt, Math.round(performance.now() - t0), {
        ...detail,
        error: error instanceof Error ? error.message.slice(0, 300) : "Step failed",
      });
      throw error;
    }
  }

  /** Records a step whose outcome the caller decided (e.g. a sub-task that reports instead of throwing). */
  async record(
    stepKey: string,
    stepType: StepType,
    status: "succeeded" | "failed" | "skipped",
    startedAt: Date,
    durationMs: number,
    detail: Record<string, unknown>,
  ) {
    await this.event(stepKey, stepType, status, startedAt, Math.round(durationMs), detail);
  }

  async skip(stepKey: string, stepType: StepType, reason: string) {
    await this.event(stepKey, stepType, "skipped", new Date(), 0, { reason });
  }

  async finish(status: ExecutionStatus, error?: string, link?: { leadId?: string | null }) {
    const { error: dbError } = await this.db
      .from("workflow_executions")
      .update({
        ...(link?.leadId ? { lead_id: link.leadId } : {}),
        status,
        error: error ? error.slice(0, 1000) : null,
        finished_at: new Date().toISOString(),
        duration_ms: Math.max(0, Date.now() - this.startedAtMs),
      })
      .eq("id", this.id);
    if (dbError) logger.error("execution.finish_failed", { code: dbError.code, status });
  }
}
