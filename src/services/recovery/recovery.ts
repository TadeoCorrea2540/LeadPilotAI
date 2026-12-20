import "server-only";
import { logger } from "@/lib/logger";
import type { DbClient } from "@/lib/supabase/server";
import { ExecutionRecorder } from "@/services/jobs/execution";
import { orchestrationOf, type JobHandler } from "@/services/jobs/types";

/** How often the cron may queue a recovery pass per workspace. */
export const RECOVERY_INTERVAL_MINUTES = 10;

type Recovered = { job_id: string; type: string; lead_id: string | null };
type ForPerson = Recovered & { status: string; error: string };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Cron: queues one recovery pass (workflow G) for each workspace that has
 * failed jobs nobody has looked at yet, at most once per interval. Returns the
 * new job ids so the caller can start them.
 */
export async function scheduleRecoverySweeps(
  db: DbClient,
  now = Date.now(),
  maxWorkspaces = 25,
): Promise<string[]> {
  const { data, error } = await db
    .from("automation_jobs")
    .select("workspace_id")
    .in("status", ["failed", "dead", "needs_review"])
    .is("recovery_checked_at", null)
    .is("reviewed_at", null)
    .neq("type", "recovery.sweep")
    .limit(500);
  if (error) {
    logger.error("recovery.schedule_lookup_failed", { code: error.code });
    return [];
  }
  const workspaces = [...new Set(data.map((r) => r.workspace_id))].slice(0, maxWorkspaces);
  const slot = Math.floor(now / (RECOVERY_INTERVAL_MINUTES * 60_000));
  const ids: string[] = [];
  for (const ws of workspaces) {
    const { data: job, error: insertError } = await db
      .from("automation_jobs")
      .insert({
        workspace_id: ws,
        type: "recovery.sweep",
        payload: {},
        idempotency_key: `recovery.sweep:${slot}`,
        max_attempts: 3,
      })
      .select("id")
      .single();
    if (insertError?.code === "23505") continue; // already queued this interval
    if (insertError) {
      logger.error("recovery.schedule_failed", { code: insertError.code });
      continue;
    }
    ids.push(job.id);
  }
  return ids;
}

/**
 * Workflow G for one workspace: looks at each new failure once, queues the
 * safe ones (transient errors on idempotent steps) one more time, and leaves
 * the rest to a person, telling the workspace's admins. Sends and bookings are
 * never repeated here.
 */
export const recoverySweepHandler: JobHandler = async (db, job, deps) => {
  const { data: workspace, error: wsError } = await db
    .from("workspaces")
    .select("is_demo")
    .eq("id", job.workspace_id)
    .single();
  if (wsError) throw wsError;

  const startedAt = new Date();
  const t0 = performance.now();
  const { data, error } = await db.rpc("recover_failed_jobs", {
    p_workspace_id: job.workspace_id,
  });
  if (error) throw error;
  const detectMs = performance.now() - t0;
  const result = data as { retried: Recovered[]; for_person: ForPerson[] };
  const retried = result.retried ?? [];
  const forPerson = result.for_person ?? [];
  if (retried.length === 0 && forPerson.length === 0) {
    return { status: "succeeded", summary: "No new failures" };
  }

  const exec = await ExecutionRecorder.start(db, {
    workspaceId: job.workspace_id,
    workflowKey: "error_recovery",
    trigger: "schedule",
    jobId: job.id,
    leadId: null,
    correlationId: job.correlation_id,
    isSimulated: workspace.is_demo,
    ...orchestrationOf(deps),
  });

  const byType = (rows: Recovered[]) =>
    rows.reduce<Record<string, number>>(
      (acc, r) => ({ ...acc, [r.type]: (acc[r.type] ?? 0) + 1 }),
      {},
    );

  await exec.record("detect_failed_jobs", "database", "succeeded", startedAt, detectMs, {
    found: retried.length + forPerson.length,
  });

  if (retried.length) {
    await exec.step("retry_safe_jobs", "database", (detail) => {
      detail.queued = retried.length;
      detail.types = byType(retried);
      detail.delay = "15 minutes";
    });
  } else {
    await exec.skip("retry_safe_jobs", "database", "Nothing safe to retry");
  }

  if (forPerson.length) {
    await exec.step("mark_needs_review", "decision", (detail) => {
      detail.for_person = forPerson.length;
      detail.types = byType(forPerson);
    });
    await exec.step("notify_admin", "notification", async (detail) => {
      const { data: admins, error: adminsError } = await db
        .from("workspace_members")
        .select("user_id")
        .eq("workspace_id", job.workspace_id)
        .in("role", ["owner", "admin"]);
      if (adminsError) throw adminsError;
      const title = `${plural(forPerson.length, "failed job")} need${forPerson.length === 1 ? "s" : ""} a person`;
      const body = [
        retried.length ? `${plural(retried.length, "job")} will be retried automatically.` : null,
        "Retry the safe ones or resolve the rest from the recovery queue.",
      ]
        .filter(Boolean)
        .join(" ");
      if (admins.length) {
        const { error: notifyError } = await db.from("notifications").insert(
          admins.map((a) => ({
            workspace_id: job.workspace_id,
            user_id: a.user_id,
            type: "recovery.needs_person",
            title,
            body,
            link: "/app/workflows/error_recovery",
          })),
        );
        if (notifyError) throw notifyError;
      }
      detail.notified = admins.length;
    });
  } else {
    await exec.skip("mark_needs_review", "decision", "Every failure was safe to retry");
    await exec.skip("notify_admin", "notification", "Nothing needs a person");
  }

  const summary = [
    retried.length ? `${plural(retried.length, "job")} queued again` : null,
    forPerson.length ? `${forPerson.length} for a person` : null,
  ]
    .filter(Boolean)
    .join(", ");
  await exec.finish(
    forPerson.length ? "needs_review" : "succeeded",
    forPerson.length ? `${summary}.` : undefined,
  );
  return { status: "succeeded", summary };
};
