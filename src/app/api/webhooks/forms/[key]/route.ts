import { after, NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/lib/env/server";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { LeadFormSubmitResult } from "@/lib/lead-forms/fields";
import { dispatchJob } from "@/services/jobs/dispatch";
import { LEAD_FORM_MAX_BYTES, submitLeadForm } from "@/services/lead-forms/submit";

/**
 * The hosted lead form posts here (Settings → Website form). The page's script
 * asks for JSON; without JavaScript the browser posts the form itself and is
 * sent back to the page with the outcome in the query string.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const wantsJson = request.headers.get("accept")?.includes("application/json") ?? false;
  let embed = false;

  const reply = (status: number, result: LeadFormSubmitResult) => {
    if (wantsJson) {
      return NextResponse.json(result, { status, headers: { "cache-control": "no-store" } });
    }
    const url = new URL(`/forms/${encodeURIComponent(key)}`, request.nextUrl.origin);
    if (embed) url.searchParams.set("embed", "1");
    url.searchParams.set("status", result.status === "sent" ? "sent" : result.error);
    return NextResponse.redirect(url, 303);
  };

  const secret = serverEnv().LEAD_WEBHOOK_SECRET;
  if (!secret) {
    return reply(503, {
      status: "error",
      error: "unavailable",
      message: "This form is not taking messages right now.",
    });
  }
  const type = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (!type.startsWith("application/x-www-form-urlencoded")) {
    return NextResponse.json({ error: "unsupported_media_type" }, { status: 415 });
  }
  const raw = await request.text();
  if (raw.length > LEAD_FORM_MAX_BYTES) {
    return reply(413, {
      status: "error",
      error: "invalid",
      message: "The message is too long. Shorten it and send again.",
    });
  }
  const fields: Record<string, string> = {};
  for (const [name, value] of new URLSearchParams(raw)) fields[name] ??= value;
  embed = fields.embed === "1";

  try {
    const outcome = await submitLeadForm(createSupabaseAdminClient(), {
      publicKey: key,
      fields,
      headers: request.headers,
      masterSecret: secret,
    });
    if (outcome.jobId) {
      const jobId = outcome.jobId;
      after(() => dispatchJob(jobId));
    }
    return reply(outcome.status, outcome.result);
  } catch (error) {
    logger.error("lead_form.unhandled", { error });
    return reply(500, {
      status: "error",
      error: "unavailable",
      message: "Something went wrong. Try again in a minute.",
    });
  }
}
