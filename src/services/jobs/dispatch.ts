import "server-only";
import { orchestratorFor } from "@/lib/integrations/n8n/registry";
import type { Orchestrator } from "@/lib/integrations/n8n/types";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Job } from "./types";
import { runJob } from "./worker";

export type DispatchOutcome = "handed_off" | Job["status"] | null;

/**
 * Starts a job that was just queued, after the response (call inside
 * `after()`). With the n8n driver the job is handed to n8n, which calls back
 * to run it; if n8n does not accept it the app runs it itself, so a missing or
 * stopped n8n never strands work. Either way the job runs at most once
 * (`claim_job`), and the cron sweep picks up anything left queued.
 */
export async function dispatchJob(
  jobId: string,
  deps: { orchestrator?: Orchestrator } = {},
): Promise<DispatchOutcome> {
  const db = createSupabaseAdminClient();
  const { data: job, error } = await db
    .from("automation_jobs")
    .select("type, correlation_id, workspaces(is_demo)")
    .eq("id", jobId)
    .maybeSingle();
  if (error || !job) {
    logger.error("job.dispatch_lookup_failed", { code: error?.code, jobId });
    return runJob(jobId);
  }
  const orchestrator =
    deps.orchestrator ?? orchestratorFor({ isDemo: job.workspaces?.is_demo ?? true }).orchestrator;

  if (orchestrator.driver === "n8n") {
    const result = await orchestrator.handOff({
      jobId,
      jobType: job.type,
      correlationId: job.correlation_id,
    });
    if (result.accepted) {
      logger.info("job.handed_off", { jobId, driver: "n8n" });
      return "handed_off";
    }
    logger.warn("job.handoff_refused", { jobId, reason: result.reason });
  }
  return runJob(jobId);
}
