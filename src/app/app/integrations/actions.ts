"use server";

import { after } from "next/server";
import { refresh } from "next/cache";
import { requireMember } from "@/lib/auth/session";
import { userMessage } from "@/lib/db/errors";
import { requestIntegrationTest } from "@/services/integrations/integrations";
import { dispatchJob } from "@/services/jobs/dispatch";

/** "Test connection" (admins): queues a read-only test and starts it after the response. */
export async function testIntegrationAction(provider: string) {
  try {
    const ctx = await requireMember("workspace.manage");
    const { jobId, reused } = await requestIntegrationTest(ctx, String(provider));
    if (!reused) after(() => dispatchJob(jobId));
    refresh();
    return { ok: true as const, message: reused ? "A test is already running." : "Testing…" };
  } catch (error) {
    return { ok: false as const, message: userMessage(error) };
  }
}
