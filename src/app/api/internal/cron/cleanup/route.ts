import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/lib/env/server";
import { logger } from "@/lib/logger";
import { isValidBearer } from "@/lib/security/bearer";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { purgeExpiredDemos } from "@/services/demo/demo";

/**
 * Scheduled cleanup: expired demo workspaces, webhook receipts older than 30
 * days (replays are refused by their signature timestamp long before) and old
 * rate-limit windows. Vercel Cron calls it with
 * `Authorization: Bearer $CRON_SECRET`; anything else is rejected.
 */
async function handle(request: NextRequest) {
  const secret = serverEnv().CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "cron_not_configured" }, { status: 503 });
  }
  if (!isValidBearer(request.headers.get("authorization"), secret)) {
    logger.warn("cron.unauthorized", { path: request.nextUrl.pathname });
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const db = createSupabaseAdminClient();
    const result = await purgeExpiredDemos(db);
    const { data: pruned, error } = await db.rpc("prune_operational_data", {});
    if (error) throw error;
    return NextResponse.json({ ok: true, ...result, pruned });
  } catch (error) {
    logger.error("cron.cleanup_failed", { error });
    return NextResponse.json({ error: "cleanup_failed" }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
