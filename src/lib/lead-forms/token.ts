import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Proof that a submission came from a form page this server rendered, and
 * when. Each page view gets a fresh token: `v1.<issued>.<nonce>.<mac>`.
 * The nonce is also the submission's idempotency key, so a double click
 * creates one lead.
 */

/** Faster than this, it is a script, not a person typing. */
export const LEAD_FORM_MIN_FILL_SECONDS = 2;
/** A page left open longer must be reloaded. */
export const LEAD_FORM_MAX_AGE_SECONDS = 24 * 60 * 60;

const keyFor = (masterSecret: string) =>
  createHmac("sha256", masterSecret).update("lead-form-token:v1").digest();

const mac = (masterSecret: string, publicKey: string, issued: number, nonce: string) =>
  createHmac("sha256", keyFor(masterSecret))
    .update(`${publicKey}.${issued}.${nonce}`)
    .digest("base64url");

export function issueLeadFormToken(masterSecret: string, publicKey: string, now = Date.now()) {
  const issued = Math.floor(now / 1000);
  const nonce = randomBytes(16).toString("base64url");
  return `v1.${issued}.${nonce}.${mac(masterSecret, publicKey, issued, nonce)}`;
}

export type LeadFormTokenCheck =
  | { ok: true; nonce: string; issued: number }
  | { ok: false; reason: "invalid" | "too_fast" | "expired" };

export function verifyLeadFormToken(
  masterSecret: string,
  publicKey: string,
  token: string,
  now = Date.now(),
): LeadFormTokenCheck {
  const m = /^v1\.(\d{1,12})\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!m) return { ok: false, reason: "invalid" };
  const issued = Number(m[1]);
  const nonce = m[2]!;
  const expected = Buffer.from(mac(masterSecret, publicKey, issued, nonce));
  const given = Buffer.from(m[3]!);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return { ok: false, reason: "invalid" };
  }
  const age = Math.floor(now / 1000) - issued;
  if (age < LEAD_FORM_MIN_FILL_SECONDS) return { ok: false, reason: "too_fast" };
  if (age > LEAD_FORM_MAX_AGE_SECONDS) return { ok: false, reason: "expired" };
  return { ok: true, nonce, issued };
}
