import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/lib/env/server";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { runStepFromN8n } from "@/services/ingestion/n8n-steps";

/**
 * n8n → app: one step of a qualification run, authorized by the run token
 * from /start (valid only while that run holds the job). Never called by browsers.
 */
export async function POST(request: NextRequest) {
  if (!serverEnv().N8N_TO_APP_SECRET) {
    return NextResponse.json({ error: "n8n_not_configured" }, { status: 503 });
  }
  const rawBody = await request.text();
  if (rawBody.length > 1024) {
    return NextResponse.json({ error: "payload_too_large" }, { status: 413 });
  }
  try {
    const result = await runStepFromN8n(createSupabaseAdminClient(), {
      rawBody,
      headers: request.headers,
    });
    return NextResponse.json(result.body, {
      status: result.status,
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    logger.error("n8n_steps.step_unhandled", { error });
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}
