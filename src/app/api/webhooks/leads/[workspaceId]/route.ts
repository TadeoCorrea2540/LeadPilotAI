import { after, NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/lib/env/server";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { ingestWebhookLead, LEAD_WEBHOOK_MAX_BYTES } from "@/services/ingestion/webhook-leads";
import { dispatchJob } from "@/services/jobs/dispatch";

/**
 * Workflow A: a lead source (a site's form backend, n8n workflow A, a CRM
 * export) posts one lead, signed with the workspace's key. See n8n/README.md.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ workspaceId: string }> },
) {
  const secret = serverEnv().LEAD_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "webhooks_not_configured" }, { status: 503 });
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "unsupported_media_type" }, { status: 415 });
  }
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > LEAD_WEBHOOK_MAX_BYTES) {
    return NextResponse.json({ error: "payload_too_large" }, { status: 413 });
  }
  const rawBody = await request.text();
  if (rawBody.length > LEAD_WEBHOOK_MAX_BYTES) {
    return NextResponse.json({ error: "payload_too_large" }, { status: 413 });
  }

  const { workspaceId } = await params;
  try {
    const result = await ingestWebhookLead(createSupabaseAdminClient(), {
      workspaceId,
      rawBody,
      headers: request.headers,
      masterSecret: secret,
    });
    if (result.jobId) {
      const jobId = result.jobId;
      after(() => dispatchJob(jobId));
    }
    const headers: Record<string, string> = { "cache-control": "no-store" };
    if (result.correlationId) headers["x-lp-correlation-id"] = result.correlationId;
    if (result.replayed) headers["x-lp-replayed"] = "true";
    return NextResponse.json(result.body, { status: result.status, headers });
  } catch (error) {
    logger.error("lead_webhook.unhandled", { error });
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}
