import "server-only";
import type { Json } from "@/types/database.types";
import { logger } from "@/lib/logger";
import type { DbClient } from "@/lib/supabase/server";

export type ReceiptSource = "lead_webhook" | "n8n_callback";

export type StoredResponse = { status: number; body: Record<string, unknown> };

export type ReceiptClaim =
  | { kind: "new"; id: string }
  /** Same key and body, already answered: send the original answer again. */
  | { kind: "replay"; response: StoredResponse }
  /** Same key and body, still being handled. */
  | { kind: "in_progress" }
  /** Same key, different body or workspace. */
  | { kind: "reused" };

/** Turns a stored `result` ({http_status, ...body}) back into a response. */
export function responseFromResult(result: Json | null | undefined): StoredResponse | null {
  if (!result || typeof result !== "object" || Array.isArray(result)) return null;
  const { http_status: status, ...body } = result as Record<string, unknown>;
  return { status: typeof status === "number" ? status : 200, body };
}

/**
 * Records a delivery by its idempotency key (unique per source). Only the
 * first delivery gets `new`; repeats are answered from the stored result.
 */
export async function claimReceipt(
  db: DbClient,
  r: {
    source: ReceiptSource;
    workspaceId: string;
    idempotencyKey: string;
    signedAt: number;
    requestHash: string;
  },
): Promise<ReceiptClaim> {
  const { data, error } = await db
    .from("webhook_receipts")
    .insert({
      workspace_id: r.workspaceId,
      source: r.source,
      idempotency_key: r.idempotencyKey,
      signature_timestamp: new Date(r.signedAt * 1000).toISOString(),
      request_hash: r.requestHash,
    })
    .select("id")
    .single();
  if (!error) return { kind: "new", id: data.id };
  if (error.code !== "23505") throw error;

  const { data: prior, error: priorError } = await db
    .from("webhook_receipts")
    .select("workspace_id, request_hash, status, result")
    .eq("source", r.source)
    .eq("idempotency_key", r.idempotencyKey)
    .single();
  if (priorError) throw priorError;
  if (prior.workspace_id !== r.workspaceId || prior.request_hash !== r.requestHash) {
    return { kind: "reused" };
  }
  const response = prior.status === "processed" ? responseFromResult(prior.result) : null;
  return response ? { kind: "replay", response } : { kind: "in_progress" };
}

/** Stores the answer so repeats get the same one. */
export async function completeReceipt(
  db: DbClient,
  id: string,
  response: StoredResponse,
  leadId?: string | null,
) {
  const { error } = await db
    .from("webhook_receipts")
    .update({
      status: "processed",
      result: { http_status: response.status, ...response.body } as { [key: string]: Json },
      processed_at: new Date().toISOString(),
      ...(leadId ? { lead_id: leadId } : {}),
    })
    .eq("id", id);
  if (error) logger.error("webhook_receipt.complete_failed", { code: error.code });
}

/** Forgets a delivery that changed nothing, so the sender may retry with the same key. */
export async function releaseReceipt(db: DbClient, id: string) {
  const { error } = await db.from("webhook_receipts").delete().eq("id", id);
  if (error) logger.error("webhook_receipt.release_failed", { code: error.code });
}

export const RECEIPT_ANSWERS = {
  reused: {
    status: 422,
    body: {
      error: "idempotency_key_reused",
      message: "This X-LP-Idempotency-Key was already used for a different request.",
    },
  },
  in_progress: {
    status: 409,
    body: {
      error: "in_progress",
      message: "This delivery is still being processed. Retry shortly.",
    },
  },
} satisfies Record<string, StoredResponse>;
