"use server";

import { after } from "next/server";
import { refresh } from "next/cache";
import { requireMember } from "@/lib/auth/session";
import { userMessage } from "@/lib/db/errors";
import { recordId } from "@/lib/validation/ids";
import { dispatchJob } from "@/services/jobs/dispatch";
import { dismissJob, retryJob } from "@/services/recovery/queue";

/** Retry a failed idempotent job now (the database refuses sends and bookings). */
export async function retryJobAction(jobId: string) {
  const id = recordId.safeParse(jobId);
  if (!id.success) return { ok: false as const, message: "Unknown job." };
  try {
    const ctx = await requireMember("leads.write");
    const queued = await retryJob(ctx, id.data);
    after(() => dispatchJob(queued));
    refresh();
    return { ok: true as const, message: "Queued again." };
  } catch (error) {
    return { ok: false as const, message: userMessage(error) };
  }
}

/** Take a job out of the recovery queue (handled elsewhere or not needed). */
export async function dismissJobAction(jobId: string) {
  const id = recordId.safeParse(jobId);
  if (!id.success) return { ok: false as const, message: "Unknown job." };
  try {
    const ctx = await requireMember("leads.write");
    await dismissJob(ctx, id.data);
    refresh();
    return { ok: true as const, message: "Dismissed." };
  } catch (error) {
    return { ok: false as const, message: userMessage(error) };
  }
}
