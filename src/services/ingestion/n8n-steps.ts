import "server-only";
import { z } from "zod";
import { logger } from "@/lib/logger";
import { verifySignedRequest } from "@/lib/security/signature";
import type { DbClient } from "@/lib/supabase/server";
import { recordId } from "@/lib/validation/ids";
import type { JobDeps } from "@/services/jobs/types";
import {
  N8N_QUALIFY_STEPS,
  reportStepFailure,
  runStep,
  startStepRun,
  type StepAnswer,
} from "@/services/qualification/stepwise";

type HeaderSource = { get(name: string): string | null };

const startRequest = z.object({
  job_id: recordId,
  n8n_execution_id: z.string().trim().min(1).max(64),
});

const stepRequest = z.discriminatedUnion("step", [
  z.object({ step: z.enum(N8N_QUALIFY_STEPS) }),
  z.object({
    step: z.literal("report_failure"),
    // Only shown in the failure message; n8n node names are short.
    failed_node: z
      .string()
      .trim()
      .max(80)
      .regex(/^[\p{L}\p{N} ._·()-]*$/u)
      .nullish(),
  }),
]);

/** Run tokens are 32 random bytes, base64url. */
const BEARER = /^Bearer ([A-Za-z0-9_-]{43})$/;

function parseJson<T>(schema: z.ZodType<T>, rawBody: string): T | null {
  try {
    const result = schema.safeParse(JSON.parse(rawBody));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/**
 * n8n → app: open a step-by-step qualification run (workflow B). Signed with
 * N8N_TO_APP_SECRET like every n8n callback; answers a run token the steps use.
 */
export async function startStepRunFromN8n(
  db: DbClient,
  req: { rawBody: string; headers: HeaderSource; secret: string },
  deps: JobDeps = {},
  now = Date.now(),
): Promise<StepAnswer> {
  const check = verifySignedRequest(req.headers, req.rawBody, req.secret, now);
  if (!check.ok) {
    logger.warn("n8n_steps.start_rejected", { reason: check.reason });
    return check.reason === "bad_idempotency_key"
      ? { status: 400, body: { error: "bad_idempotency_key" } }
      : { status: 401, body: { error: "unauthorized" } };
  }
  const parsed = parseJson(startRequest, req.rawBody);
  if (!parsed) return { status: 422, body: { error: "invalid_payload" } };
  return startStepRun(db, { jobId: parsed.job_id, n8nExecutionId: parsed.n8n_execution_id }, deps);
}

/** n8n → app: one step of a run, or n8n reporting that it gave up. */
export async function runStepFromN8n(
  db: DbClient,
  req: { rawBody: string; headers: HeaderSource },
  deps: JobDeps = {},
): Promise<StepAnswer> {
  const token = BEARER.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!token) return { status: 401, body: { error: "unauthorized" } };
  const parsed = parseJson(stepRequest, req.rawBody);
  if (!parsed) return { status: 422, body: { error: "invalid_payload" } };
  if (parsed.step === "report_failure") {
    return reportStepFailure(db, { token, failedNode: parsed.failed_node ?? null });
  }
  return runStep(db, { token, step: parsed.step }, deps);
}
