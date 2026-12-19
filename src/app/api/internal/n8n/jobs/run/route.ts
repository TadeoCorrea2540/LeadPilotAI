import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/lib/env/server";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { runJobFromN8n } from "@/services/ingestion/n8n-callback";

/** n8n → app callback: run one queued job. Never called by browsers. */
export async function POST(request: NextRequest) {
  const secret = serverEnv().N8N_TO_APP_SECRET;
  if (!secret) return NextResponse.json({ error: "n8n_not_configured" }, { status: 503 });
  const rawBody = await request.text();
  if (rawBody.length > 4096) {
    return NextResponse.json({ error: "payload_too_large" }, { status: 413 });
  }
  try {
    const result = await runJobFromN8n(createSupabaseAdminClient(), {
      rawBody,
      headers: request.headers,
      secret,
    });
    return NextResponse.json(result.body, {
      status: result.status,
      headers: {
        "cache-control": "no-store",
        ...(result.replayed ? { "x-lp-replayed": "true" } : {}),
      },
    });
  } catch (error) {
    logger.error("n8n_callback.unhandled", { error });
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}
