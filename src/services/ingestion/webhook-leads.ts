import "server-only";
import { randomUUID } from "node:crypto";
import type { Json } from "@/types/database.types";
import { logger } from "@/lib/logger";
import { clientIpFromHeaders, ipRateLimitKey } from "@/lib/security/client-ip";
import { hitRateLimit } from "@/lib/security/rate-limit";
import {
  SIGNATURE_HEADERS,
  sha256Hex,
  verifySignedRequest,
  workspaceWebhookKey,
} from "@/lib/security/signature";
import type { DbClient } from "@/lib/supabase/server";
import { recordId } from "@/lib/validation/ids";
import {
  toIngestPayload,
  webhookLeadSchema,
  type WebhookLead,
} from "@/lib/validation/webhook-lead";
import { ExecutionRecorder } from "@/services/jobs/execution";
import { claimReceipt, RECEIPT_ANSWERS, releaseReceipt, responseFromResult } from "./receipts";

/** Leads one workspace may push per minute. */
export const LEAD_WEBHOOK_PER_MINUTE = 120;
/** Requests per client IP per minute, counted before the signature is checked. */
export const LEAD_WEBHOOK_PER_IP_PER_MINUTE = 300;
/** Largest accepted body. */
export const LEAD_WEBHOOK_MAX_BYTES = 64 * 1024;

export type IngestResponse = {
  status: number;
  body: Record<string, unknown>;
  correlationId?: string;
  /** Qualification job to start after the response. */
  jobId?: string;
  replayed?: boolean;
};

type HeaderSource = { get(name: string): string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class InvalidPayload extends Error {
  constructor(readonly issues: { path: string; message: string }[]) {
    super(`Invalid payload: ${issues.map((i) => `${i.path || "body"}: ${i.message}`).join("; ")}`);
  }
}

function parsePayload(rawBody: string): WebhookLead {
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    throw new InvalidPayload([{ path: "", message: "Body must be JSON." }]);
  }
  const parsed = webhookLeadSchema.safeParse(json);
  if (!parsed.success) {
    throw new InvalidPayload(
      parsed.error.issues.slice(0, 10).map((i) => ({
        path: i.path.map(String).join("."),
        message: i.message,
      })),
    );
  }
  return parsed.data;
}

/**
 * Workflow A, signed lead webhook. Checks the workspace's signature, rate
 * limit and idempotency key, then records a `lead_ingestion` execution whose
 * steps validate, look for duplicates and create the lead (with its
 * qualification job) in one RPC. Runs with the service role: the signature is
 * the caller's authorization for this one workspace.
 */
export async function ingestWebhookLead(
  db: DbClient,
  req: { workspaceId: string; rawBody: string; headers: HeaderSource; masterSecret: string },
  now = Date.now(),
): Promise<IngestResponse> {
  const workspaceId = req.workspaceId.toLowerCase();
  if (!recordId.safeParse(workspaceId).success) {
    return { status: 404, body: { error: "not_found" } };
  }

  // Unsigned noise is limited too: per client IP, before any signature work.
  const ip = clientIpFromHeaders(req.headers);
  if (
    ip !== "unknown" &&
    !(await hitRateLimit(ipRateLimitKey("lead-webhook", ip), 60, LEAD_WEBHOOK_PER_IP_PER_MINUTE))
  ) {
    return { status: 429, body: { error: "rate_limited", retry_after_seconds: 60 } };
  }

  const key = workspaceWebhookKey(req.masterSecret, workspaceId);
  const check = verifySignedRequest(req.headers, req.rawBody, key, now);
  if (!check.ok) {
    logger.warn("lead_webhook.rejected", { reason: check.reason, workspaceId });
    if (check.reason === "bad_idempotency_key") {
      return {
        status: 400,
        body: {
          error: "bad_idempotency_key",
          message: "Send X-LP-Idempotency-Key (8–200 characters: letters, digits, . _ : -).",
        },
      };
    }
    return { status: 401, body: { error: "unauthorized" } };
  }

  const { data: workspace, error: wsError } = await db
    .from("workspaces")
    .select("id, is_template")
    .eq("id", workspaceId)
    .maybeSingle();
  if (wsError) throw wsError;
  if (!workspace || workspace.is_template) return { status: 404, body: { error: "not_found" } };

  if (!(await hitRateLimit(`lead-webhook:${workspaceId}`, 60, LEAD_WEBHOOK_PER_MINUTE))) {
    return { status: 429, body: { error: "rate_limited", retry_after_seconds: 60 } };
  }

  const headerCorrelation = req.headers.get(SIGNATURE_HEADERS.correlationId);
  const correlationId =
    headerCorrelation && UUID.test(headerCorrelation) ? headerCorrelation : randomUUID();

  return runLeadIngestion(db, {
    workspaceId,
    rawBody: req.rawBody,
    idempotencyKey: check.idempotencyKey,
    signedAt: check.timestamp,
    correlationId,
    channel: "signed_webhook",
  });
}

/**
 * The part of workflow A after the sender is trusted: the receipt (so a
 * repeat gets the first answer), then a `lead_ingestion` execution whose
 * steps validate, look for duplicates and create the lead with its
 * qualification job in one RPC. Shared by the signed webhook and the hosted
 * form (services/lead-forms/submit.ts). `rawBody` is the webhook's JSON.
 */
export async function runLeadIngestion(
  db: DbClient,
  req: {
    workspaceId: string;
    rawBody: string;
    idempotencyKey: string;
    /** Unix seconds: when the sender signed (webhook) or the page was served (form). */
    signedAt: number;
    correlationId: string;
    channel: "signed_webhook" | "hosted_form";
  },
): Promise<IngestResponse> {
  const { workspaceId, correlationId } = req;
  const requestHash = sha256Hex(req.rawBody);

  const claim = await claimReceipt(db, {
    source: "lead_webhook",
    workspaceId,
    idempotencyKey: req.idempotencyKey,
    signedAt: req.signedAt,
    requestHash,
  });
  if (claim.kind === "replay") return { ...claim.response, replayed: true, correlationId };
  if (claim.kind !== "new") return RECEIPT_ANSWERS[claim.kind];
  const receiptId = claim.id;

  const exec = await ExecutionRecorder.start(db, {
    workspaceId,
    workflowKey: "lead_ingestion",
    trigger: "webhook",
    correlationId,
    isSimulated: false,
  });
  // Nothing was created: let the sender retry with the same key.
  const forget = () => releaseReceipt(db, receiptId);

  try {
    await exec.step("receive", "trigger", (detail) => {
      if (req.channel === "signed_webhook") detail.signature = "valid";
      else detail.channel = req.channel;
      detail.bytes = req.rawBody.length;
    });

    const payload = await exec.step("validate_payload", "validation", (detail) => {
      const value = parsePayload(req.rawBody);
      detail.source = value.source;
      detail.has_external_id = value.externalId !== null;
      detail.has_company = Boolean(value.lead.companyDomain ?? value.lead.companyName);
      return value;
    });

    await exec.step("deduplicate", "database", async (detail) => {
      let match = "none";
      if (payload.externalId) {
        const { data, error } = await db
          .from("leads")
          .select("id")
          .eq("workspace_id", workspaceId)
          .eq("source", payload.source)
          .eq("external_source_id", payload.externalId)
          .limit(1);
        if (error) throw error;
        if (data[0]) match = "external_id";
      }
      if (match === "none") {
        const { data, error } = await db
          .from("leads")
          .select("id")
          .eq("workspace_id", workspaceId)
          .eq("email_normalized", payload.lead.email)
          .is("archived_at", null)
          .limit(1);
        if (error) throw error;
        if (data[0]) match = "email";
      }
      detail.match = match;
    });

    const result = await exec.step("create_lead", "database", async (detail) => {
      const { data, error } = await db.rpc("ingest_webhook_lead", {
        p_receipt_id: receiptId,
        p_lead: toIngestPayload(payload),
        p_correlation_id: correlationId,
      });
      if (error) throw error;
      const value = (data ?? {}) as Record<string, unknown>;
      detail.outcome = value.status;
      if (value.qualification) detail.qualification = value.qualification;
      return value;
    });

    const leadId = typeof result.lead_id === "string" ? result.lead_id : null;
    await exec.finish("succeeded", undefined, { leadId });
    // The RPC stored this answer on the receipt for repeats.
    const response = responseFromResult(result as Json) ?? {
      status: 500,
      body: { error: "internal_error" },
    };
    const jobId =
      typeof result.qualification_job_id === "string" ? result.qualification_job_id : undefined;
    logger.info("lead_webhook.processed", { workspaceId, status: result.status, correlationId });
    return { ...response, replayed: false, correlationId, jobId };
  } catch (error) {
    await forget();
    if (error instanceof InvalidPayload) {
      await exec.finish("failed", error.message);
      return {
        status: 422,
        body: { error: "invalid_payload", issues: error.issues },
        correlationId,
      };
    }
    const code = (error as { code?: string } | null)?.code;
    if (code === "54000") {
      await exec.finish("failed", "Demo workspace lead limit reached.");
      return {
        status: 429,
        body: { error: "lead_limit", message: "Demo workspaces are limited to 200 leads." },
        correlationId,
      };
    }
    await exec.finish("failed", "Could not save the lead.");
    logger.error("lead_webhook.failed", { error, workspaceId, correlationId });
    return { status: 500, body: { error: "internal_error" }, correlationId };
  }
}
