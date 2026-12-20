import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/lib/env/server";
import { logger } from "@/lib/logger";
import { isValidBearer } from "@/lib/security/bearer";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { scheduleGmailPoll } from "@/services/ingestion/gmail";
import { dispatchJob } from "@/services/jobs/dispatch";
import { runDueJobs } from "@/services/jobs/worker";
import { scheduleRecoverySweeps } from "@/services/recovery/recovery";

/**
 * Job sweeper: requeues jobs whose worker died, then runs due jobs (retries
 * waiting for their backoff). When Gmail ingestion is configured it also
 * queues an inbox check, at most once per poll interval, and a recovery pass
 * (workflow G) for each workspace with new failures. Called by cron with
 * `Authorization: Bearer $CRON_SECRET`.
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
    const gmailCheckJobId = await scheduleGmailPoll(db);
    // Recovery passes are handed to n8n when it's the driver, like any job.
    const recoveryJobIds = await scheduleRecoverySweeps(db);
    for (const id of recoveryJobIds) await dispatchJob(id);
    const result = await runDueJobs(10);
    return NextResponse.json({
      ok: true,
      ...result,
      gmailCheckQueued: gmailCheckJobId !== null,
      recoveryPassesQueued: recoveryJobIds.length,
    });
  } catch (error) {
    logger.error("cron.jobs_failed", { error });
    return NextResponse.json({ error: "jobs_failed" }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
