import "server-only";
import { randomUUID } from "node:crypto";
import {
  LEAD_FORM_FIELDS,
  LEAD_FORM_HONEYPOT,
  LEAD_FORM_KEY,
  type LeadFormSubmitResult,
} from "@/lib/lead-forms/fields";
import { verifyLeadFormToken } from "@/lib/lead-forms/token";
import { logger } from "@/lib/logger";
import { clientIpFromHeaders, ipRateLimitKey } from "@/lib/security/client-ip";
import { hitRateLimit } from "@/lib/security/rate-limit";
import type { DbClient } from "@/lib/supabase/server";
import { LEAD_WEBHOOK_PER_MINUTE, runLeadIngestion } from "@/services/ingestion/webhook-leads";

/** Submissions one visitor (IP) may send to one form per 10 minutes. */
export const LEAD_FORM_PER_IP_PER_10_MINUTES = 10;
/** Largest accepted body: every field at its maximum fits. */
export const LEAD_FORM_MAX_BYTES = 32 * 1024;

export type LeadFormSubmitOutcome = {
  status: number;
  result: LeadFormSubmitResult;
  /** Qualification job to start after the response. */
  jobId?: string;
};

type HeaderSource = { get(name: string): string | null };

const fail = (
  status: number,
  error: Extract<LeadFormSubmitResult, { status: "error" }>["error"],
  message: string,
  fields?: Extract<LeadFormSubmitResult, { status: "error" }>["fields"],
): LeadFormSubmitOutcome => ({
  status,
  result: { status: "error", error, message, ...(fields ? { fields } : {}) },
});

const SENT: LeadFormSubmitOutcome = { status: 200, result: { status: "sent" } };

const RELOAD = "This form has expired. Reload the page and send it again.";

/**
 * A visitor sent the hosted form. Runs with the service role: the public
 * address picks the workspace, the page token proves the page was served here
 * (and is the idempotency key), and the honeypot plus rate limits keep
 * scripts out. Then it is workflow A like any webhook lead.
 *
 * The answer never says whether the email was already a lead: "sent" either way.
 */
export async function submitLeadForm(
  db: DbClient,
  req: {
    publicKey: string;
    fields: Record<string, string>;
    headers: HeaderSource;
    masterSecret: string;
  },
  now = Date.now(),
): Promise<LeadFormSubmitOutcome> {
  const notFound = fail(404, "not_found", "This form does not exist or is turned off.");
  if (!LEAD_FORM_KEY.test(req.publicKey)) return notFound;

  const ip = clientIpFromHeaders(req.headers);
  if (ip === "unknown") {
    logger.warn("rate_limit.client_ip_unknown", { form: "lead-form" });
  } else if (
    !(await hitRateLimit(
      ipRateLimitKey(`lead-form:${req.publicKey}`, ip),
      600,
      LEAD_FORM_PER_IP_PER_10_MINUTES,
    ))
  ) {
    return fail(429, "rate_limited", "Too many messages from your network. Try again later.");
  }

  const { data: form, error } = await db
    .from("lead_forms")
    .select("workspace_id, enabled, fields")
    .eq("public_key", req.publicKey)
    .maybeSingle();
  if (error) throw error;
  if (!form?.enabled) return notFound;
  const { data: ws, error: wsError } = await db
    .from("workspaces")
    .select("is_template, is_demo, demo_expires_at")
    .eq("id", form.workspace_id)
    .single();
  if (wsError) throw wsError;
  if (ws.is_template || (ws.is_demo && Date.parse(ws.demo_expires_at ?? "") <= now)) {
    return notFound;
  }

  if ((req.fields[LEAD_FORM_HONEYPOT] ?? "").trim() !== "") {
    // Answer like a success so the script learns nothing.
    logger.info("lead_form.honeypot", { workspaceId: form.workspace_id });
    return SENT;
  }

  const token = verifyLeadFormToken(req.masterSecret, req.publicKey, req.fields.token ?? "", now);
  if (!token.ok) {
    logger.info("lead_form.token_rejected", {
      reason: token.reason,
      workspaceId: form.workspace_id,
    });
    return token.reason === "too_fast"
      ? fail(400, "expired", "That was quick. Check the form and send it again.")
      : fail(400, "expired", RELOAD);
  }

  if (!(await hitRateLimit(`lead-webhook:${form.workspace_id}`, 60, LEAD_WEBHOOK_PER_MINUTE))) {
    return fail(429, "rate_limited", "This form is busy. Try again in a minute.");
  }

  // Only the fields this form shows; the visitor cannot add others.
  const shown = new Set<string>(form.fields.filter((f) => LEAD_FORM_FIELDS.includes(f as never)));
  const lead: Record<string, string> = { source: "form" };
  for (const name of ["full_name", "email", ...shown]) {
    const value = req.fields[name];
    if (typeof value === "string" && value.trim() !== "") lead[name] = value;
  }
  lead.full_name ??= "";
  lead.email ??= "";

  const response = await runLeadIngestion(db, {
    workspaceId: form.workspace_id,
    rawBody: JSON.stringify(lead),
    idempotencyKey: `form:${token.nonce}`,
    signedAt: token.issued,
    correlationId: randomUUID(),
    channel: "hosted_form",
  });

  // 201 created, 200 duplicate, 409 the same click still being handled.
  if (response.status === 201 || response.status === 200 || response.status === 409) {
    return { ...SENT, jobId: response.jobId };
  }
  if (response.status === 422 && response.body.error === "invalid_payload") {
    const issues = (response.body.issues ?? []) as { path: string; message: string }[];
    const fields: Record<string, string> = {};
    for (const issue of issues) {
      // The lead schema speaks to the team ("the lead's name"); this is the visitor.
      fields[issue.path] ??= issue.path === "full_name" ? "Enter your name." : issue.message;
    }
    return fail(422, "invalid", "Check the highlighted fields.", fields);
  }
  if (response.status === 422) return fail(400, "expired", RELOAD);
  if (response.status === 429) {
    return fail(503, "unavailable", "This form is not taking messages right now.");
  }
  return fail(500, "unavailable", "Something went wrong. Try again in a minute.");
}
