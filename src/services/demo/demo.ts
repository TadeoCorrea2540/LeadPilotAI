import "server-only";
import { headers } from "next/headers";
import { getSessionUser, listMyWorkspaces, type Ctx } from "@/lib/auth/session";
import { AppError, toAppError } from "@/lib/db/errors";
import { serverEnv } from "@/lib/env/server";
import { logger } from "@/lib/logger";
import { clientIpFromHeaders, ipRateLimitKey } from "@/lib/security/client-ip";
import { hitRateLimit } from "@/lib/security/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient, type DbClient } from "@/lib/supabase/server";

/**
 * Demo provisioning. Every visitor gets their own workspace, cloned from the
 * seeded template and owned by a Supabase anonymous user, so RLS isolates demo
 * visitors from each other exactly like real tenants.
 */

async function cloneFor(supabase: DbClient): Promise<string> {
  const { data, error } = await supabase.rpc("clone_demo_workspace", {
    p_ttl_hours: serverEnv().DEMO_TTL_HOURS,
  });
  if (error || !data) {
    logger.warn("demo.clone_failed", { code: error?.code, message: error?.message });
    throw toAppError(error);
  }
  return data;
}

/**
 * Returns the id of the caller's demo workspace, creating an anonymous session
 * and a fresh demo when needed. Reuses an existing demo instead of resetting it.
 */
export async function startDemoSession(): Promise<string> {
  let user = await getSessionUser();
  if (user) {
    const existing = (await listMyWorkspaces()).find((w) => w.isDemo);
    if (existing) return existing.id;
    // The session token is checked locally, so it can outlive its user (an
    // expired demo purged by cron). Confirm with Auth before reusing it.
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.getUser();
    if (error) {
      logger.info("demo.stale_session", { status: error.status });
      await supabase.auth.signOut({ scope: "local" });
      user = null;
    }
  }

  // Only brand-new sessions count against the per-IP budget.
  const ip = clientIpFromHeaders(await headers());
  if (ip === "unknown") {
    // Without a proxy-provided IP every visitor would share one bucket and lock
    // each other out; Supabase's own anonymous sign-in limit still applies.
    logger.warn("demo.client_ip_unknown");
  } else if (!user || !user.isAnonymous) {
    const allowed = await hitRateLimit(
      ipRateLimitKey("demo-start", ip),
      3600,
      serverEnv().DEMO_STARTS_PER_IP_PER_HOUR,
    );
    if (!allowed) {
      throw new AppError(
        "rate_limited",
        "Too many demo sessions from your network. Try again later.",
      );
    }
  }

  const supabase = await createSupabaseServerClient();
  if (!user) {
    const { error } = await supabase.auth.signInAnonymously();
    if (error) {
      logger.warn("demo.anonymous_sign_in_failed", { code: error.code, status: error.status });
      throw new AppError(
        error.status === 429 ? "rate_limited" : "unknown",
        error.status === 429
          ? "Too many demo sessions from your network. Try again later."
          : "The demo could not be started. Please try again.",
      );
    }
  }

  const workspaceId = await cloneFor(supabase);
  logger.info("demo.started", { workspaceId, newSession: !user });
  return workspaceId;
}

/** Restores the caller's own demo workspace to the sample data. */
export async function resetDemo(ctx: Ctx): Promise<string> {
  if (!ctx.isDemo) throw new AppError("invalid_state", "Only demo workspaces can be reset.");
  const workspaceId = await cloneFor(ctx.supabase);
  logger.info("demo.reset", { previous: ctx.workspace.id, workspaceId });
  return workspaceId;
}

/**
 * Leaves the demo: deletes the caller's demo workspace and, for anonymous
 * visitors, the anonymous account itself. The caller signs out afterwards.
 */
export async function exitDemo(ctx: Ctx): Promise<void> {
  if (!ctx.isDemo) throw new AppError("invalid_state", "This is not a demo workspace.");
  const { error } = await ctx.supabase.from("workspaces").delete().eq("id", ctx.workspace.id);
  if (error) throw toAppError(error);
  if (ctx.user.isAnonymous) {
    const others = (await listMyWorkspaces()).filter((w) => w.id !== ctx.workspace.id);
    if (others.length === 0) {
      const { error: deleteError } = await createSupabaseAdminClient().auth.admin.deleteUser(
        ctx.user.id,
      );
      if (deleteError) logger.warn("demo.exit_user_delete_failed", { code: deleteError.code });
    }
  }
}

export type DemoPurgeResult = { workspaces: number; users: number; rateLimitBuckets: number };

/**
 * Cron job: deletes expired demo workspaces, then the anonymous users that
 * owned them (never a registered account, never a user who still belongs to
 * another workspace), then old rate-limit windows.
 */
export async function purgeExpiredDemos(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  batchSize = 100,
): Promise<DemoPurgeResult> {
  const { data: purged, error } = await admin.rpc("purge_expired_demo_workspaces", {
    p_limit: batchSize,
  });
  if (error) throw toAppError(error);

  let users = 0;
  const owners = [...new Set((purged ?? []).flatMap((r) => (r.owner_id ? [r.owner_id] : [])))];
  for (const ownerId of owners) {
    const { data: found } = await admin.auth.admin.getUserById(ownerId);
    if (!found.user?.is_anonymous) continue;
    const { count } = await admin
      .from("workspace_members")
      .select("id", { count: "exact", head: true })
      .eq("user_id", ownerId);
    if ((count ?? 0) > 0) continue;
    const { error: deleteError } = await admin.auth.admin.deleteUser(ownerId);
    if (deleteError) logger.warn("demo.purge_user_failed", { code: deleteError.code });
    else users += 1;
  }

  const cutoff = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count: buckets, error: bucketError } = await admin
    .from("rate_limit_buckets")
    .delete({ count: "exact" })
    .lt("window_start", cutoff);
  if (bucketError) logger.warn("demo.purge_buckets_failed", { code: bucketError.code });

  const result = { workspaces: purged?.length ?? 0, users, rateLimitBuckets: buckets ?? 0 };
  logger.info("demo.purged", result);
  return result;
}
