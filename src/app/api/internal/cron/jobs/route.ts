import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/lib/env/server";
import { logger } from "@/lib/logger";
import { isValidBearer } from "@/lib/security/bearer";
import { runDueJobs } from "@/services/jobs/worker";

/**
 * Job sweeper: requeues jobs whose worker died, then runs due jobs (retries
 * waiting for their backoff). Called by cron with `Authorization: Bearer $CRON_SECRET`.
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
    const result = await runDueJobs(10);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    logger.error("cron.jobs_failed", { error });
    return NextResponse.json({ error: "jobs_failed" }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
