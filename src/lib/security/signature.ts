import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed HTTP requests between LeadPilot, n8n and lead sources.
 *
 *   X-LP-Timestamp:       unix seconds when the request was signed
 *   X-LP-Signature:       "sha256=" + hex HMAC-SHA256(key, timestamp + "." + raw body)
 *   X-LP-Idempotency-Key: the sender's id for this delivery (8–200 chars)
 *
 * A request is accepted only within ±5 minutes of its timestamp, so a captured
 * request cannot be replayed later; within that window the idempotency key
 * makes a repeat return the original result.
 */
export const SIGNATURE_HEADERS = {
  timestamp: "x-lp-timestamp",
  signature: "x-lp-signature",
  idempotencyKey: "x-lp-idempotency-key",
  correlationId: "x-lp-correlation-id",
} as const;

export const SIGNATURE_TOLERANCE_SECONDS = 300;

const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{8,200}$/;

export function hmacHex(key: string, value: string): string {
  return createHmac("sha256", key).update(value).digest("hex");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** The X-LP-Signature value for a body signed at `timestamp`. */
export function signBody(key: string, timestamp: number | string, body: string): string {
  return `sha256=${hmacHex(key, `${timestamp}.${body}`)}`;
}

/** Headers for an outgoing signed request. */
export function signedHeaders(
  key: string,
  body: string,
  idempotencyKey: string,
  now = Date.now(),
): Record<string, string> {
  const timestamp = Math.floor(now / 1000);
  return {
    "content-type": "application/json",
    [SIGNATURE_HEADERS.timestamp]: String(timestamp),
    [SIGNATURE_HEADERS.signature]: signBody(key, timestamp, body),
    [SIGNATURE_HEADERS.idempotencyKey]: idempotencyKey,
  };
}

/**
 * Signing key for one workspace's lead webhook. Derived from the deployment's
 * LEAD_WEBHOOK_SECRET, so it is never stored, a key works for one workspace
 * only, and it reveals nothing about the master secret or other workspaces.
 */
export function workspaceWebhookKey(masterSecret: string, workspaceId: string): string {
  return hmacHex(masterSecret, `lead-webhook:v1:${workspaceId.toLowerCase()}`);
}

export type SignatureCheck =
  | { ok: true; timestamp: number; idempotencyKey: string }
  | {
      ok: false;
      reason:
        | "missing_headers"
        | "bad_timestamp"
        | "stale_timestamp"
        | "bad_signature"
        | "bad_idempotency_key";
    };

type HeaderSource = { get(name: string): string | null };

/** Checks the timestamp window, the signature (constant time) and the idempotency key. */
export function verifySignedRequest(
  headers: HeaderSource,
  rawBody: string,
  key: string,
  now = Date.now(),
): SignatureCheck {
  const ts = headers.get(SIGNATURE_HEADERS.timestamp);
  const signature = headers.get(SIGNATURE_HEADERS.signature);
  const idempotencyKey = headers.get(SIGNATURE_HEADERS.idempotencyKey);
  if (!ts || !signature || !key) return { ok: false, reason: "missing_headers" };
  if (!/^\d{1,12}$/.test(ts)) return { ok: false, reason: "bad_timestamp" };
  const timestamp = Number(ts);
  if (Math.abs(Math.floor(now / 1000) - timestamp) > SIGNATURE_TOLERANCE_SECONDS) {
    return { ok: false, reason: "stale_timestamp" };
  }
  // Hash both sides so the comparison never depends on the received length.
  const expected = createHash("sha256")
    .update(signBody(key, ts, rawBody))
    .digest();
  const received = createHash("sha256").update(signature.trim()).digest();
  if (!timingSafeEqual(expected, received)) return { ok: false, reason: "bad_signature" };
  // Checked after the signature, so unsigned probes learn nothing about key rules.
  if (!idempotencyKey || !IDEMPOTENCY_KEY.test(idempotencyKey)) {
    return { ok: false, reason: "bad_idempotency_key" };
  }
  return { ok: true, timestamp, idempotencyKey };
}
