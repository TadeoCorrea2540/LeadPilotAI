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

/**
 * Reachability check: GET <instance>/healthz, which n8n's main server always
 * serves (200 = reachable; it doesn't check n8n's database). The instance is
 * the origin of N8N_WEBHOOK_BASE_URL (webhooks live under /webhook on it).
 */
export async function checkN8n(
  webhookBaseUrl: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 5000,
): Promise<{ ok: boolean; message: string }> {
  let url: URL;
  try {
    url = new URL("/healthz", new URL(webhookBaseUrl).origin);
  } catch {
    return { ok: false, message: "N8N_WEBHOOK_BASE_URL isn't a valid URL." };
  }
  try {
    const res = await fetchImpl(url, {
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
    return res.status === 200
      ? { ok: true, message: "n8n answered its health check." }
      : { ok: false, message: `n8n's health check answered HTTP ${res.status}.` };
  } catch {
    return { ok: false, message: "n8n could not be reached (health check)." };
  }
}
