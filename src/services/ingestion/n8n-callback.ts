import "server-only";
import { z } from "zod";
import { logger } from "@/lib/logger";
import { sha256Hex, verifySignedRequest } from "@/lib/security/signature";
import type { DbClient } from "@/lib/supabase/server";
import { recordId } from "@/lib/validation/ids";
import type { JobDeps } from "@/services/jobs/types";
import { runJob } from "@/services/jobs/worker";
import { claimReceipt, completeReceipt, RECEIPT_ANSWERS, type StoredResponse } from "./receipts";

type HeaderSource = { get(name: string): string | null };

const runRequest = z.object({
  job_id: recordId,
  n8n_execution_id: z.string().trim().min(1).max(64).optional(),
});

export type CallbackResponse = StoredResponse & { replayed?: boolean };

/**
 * n8n → app: run one queued job (workflows B, D, D2). n8n only sequences; the
 * job's steps, validation, AI calls and writes all happen here, recorded as a
 * workflow execution with driver `n8n`. Signed with N8N_TO_APP_SECRET; the
 * idempotency key makes a retried callback return the first answer, and
 * `claim_job` makes sure a job runs once even if the app already ran it.
 */
export async function runJobFromN8n(
  db: DbClient,
  req: { rawBody: string; headers: HeaderSource; secret: string },
  deps: { run?: (jobId: string, deps: JobDeps) => ReturnType<typeof runJob> } = {},
  now = Date.now(),
): Promise<CallbackResponse> {
  const check = verifySignedRequest(req.headers, req.rawBody, req.secret, now);
  if (!check.ok) {
    logger.warn("n8n_callback.rejected", { reason: check.reason });
    return check.reason === "bad_idempotency_key"
      ? { status: 400, body: { error: "bad_idempotency_key" } }
      : { status: 401, body: { error: "unauthorized" } };
  }

  let parsed: z.output<typeof runRequest>;
  try {
    const result = runRequest.safeParse(JSON.parse(req.rawBody));
    if (!result.success) return { status: 422, body: { error: "invalid_payload" } };
    parsed = result.data;
  } catch {
    return { status: 422, body: { error: "invalid_payload" } };
  }

  const { data: job, error } = await db
    .from("automation_jobs")
    .select("id, workspace_id")
    .eq("id", parsed.job_id)
    .maybeSingle();
  if (error) throw error;
  if (!job) return { status: 404, body: { error: "not_found" } };

  const claim = await claimReceipt(db, {
    source: "n8n_callback",
    workspaceId: job.workspace_id,
    idempotencyKey: check.idempotencyKey,
    signedAt: check.timestamp,
    requestHash: sha256Hex(req.rawBody),
  });
  if (claim.kind === "replay") return { ...claim.response, replayed: true };
  if (claim.kind !== "new") return RECEIPT_ANSWERS[claim.kind];

  const status = await (deps.run ?? runJob)(job.id, {
    orchestration: { driver: "n8n", n8nExecutionId: parsed.n8n_execution_id ?? null },
  });
  const response: StoredResponse = status
    ? { status: 200, body: { job_id: job.id, status } }
    : {
        status: 200,
        body: {
          job_id: job.id,
          status: "skipped",
          reason: "The job is not queued (already running, finished or waiting to retry).",
        },
      };
  await completeReceipt(db, claim.id, response);
  logger.info("n8n_callback.ran", { jobId: job.id, status: response.body.status });
  return response;
}
