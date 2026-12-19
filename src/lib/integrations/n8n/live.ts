import "server-only";
import { signedHeaders } from "@/lib/security/signature";
import { isN8nJobType, N8N_JOB_WEBHOOKS } from "./paths";
import type { HandoffResult, JobHandoff, Orchestrator } from "./types";

export type N8nConfig = {
  /** e.g. http://localhost:5678/webhook */
  webhookBaseUrl: string;
  /** APP_TO_N8N_SECRET */
  secret: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
};

/**
 * Hands jobs to n8n with a signed POST. n8n answers 202 once it has checked
 * the signature; it then calls /api/internal/n8n/jobs/run, which runs the job
 * in the app. Anything else counts as not accepted.
 */
export function createN8nOrchestrator(config: N8nConfig): Orchestrator {
  const doFetch = config.fetchImpl ?? fetch;
  const base = config.webhookBaseUrl.replace(/\/+$/, "");
  return {
    driver: "n8n",
    async handOff(job: JobHandoff): Promise<HandoffResult> {
      if (!isN8nJobType(job.jobType)) {
        return { accepted: false, reason: `no n8n workflow for ${job.jobType}` };
      }
      const body = JSON.stringify({
        job_id: job.jobId,
        job_type: job.jobType,
        correlation_id: job.correlationId,
      });
      try {
        const response = await doFetch(`${base}/${N8N_JOB_WEBHOOKS[job.jobType]}`, {
          method: "POST",
          headers: signedHeaders(config.secret, body, `job:${job.jobId}`),
          body,
          redirect: "error",
          signal: AbortSignal.timeout(config.timeoutMs ?? 5000),
        });
        // Drain the body so the connection can be reused.
        await response.text().catch(() => "");
        return response.status >= 200 && response.status < 300
          ? { accepted: true }
          : { accepted: false, reason: `n8n answered ${response.status}` };
      } catch (error) {
        const name = error instanceof Error ? error.name : "Error";
        return {
          accepted: false,
          reason: name === "TimeoutError" ? "n8n timed out" : "n8n unreachable",
        };
      }
    },
  };
}
