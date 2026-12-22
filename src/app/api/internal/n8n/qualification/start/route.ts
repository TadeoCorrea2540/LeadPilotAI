import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/lib/env/server";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { startStepRunFromN8n } from "@/services/ingestion/n8n-steps";

/** n8n → app: open a step-by-step qualification run (workflow B). Never called by browsers. */
export async function POST(request: NextRequest) {
  const secret = serverEnv().N8N_TO_APP_SECRET;
  if (!secret) return NextResponse.json({ error: "n8n_not_configured" }, { status: 503 });
  const rawBody = await request.text();
  if (rawBody.length > 4096) {
    return NextResponse.json({ error: "payload_too_large" }, { status: 413 });
  }
  try {
    const result = await startStepRunFromN8n(createSupabaseAdminClient(), {
      rawBody,
      headers: request.headers,
      secret,
    });
    return NextResponse.json(result.body, {
      status: result.status,
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    logger.error("n8n_steps.start_unhandled", { error });
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}
