import "server-only";
import type { Ctx } from "@/lib/auth/session";
import { AppError, toAppError } from "@/lib/db/errors";
import { serverEnv } from "@/lib/env/server";
import { testConnection, type ConnectionTestResult } from "@/lib/integrations/connection-test";
import {
  INTEGRATION_PROVIDERS,
  integrationConfig,
  integrationState,
  isIntegrationProvider,
  type IntegrationConfig,
  type IntegrationProvider,
  type IntegrationState,
} from "@/lib/integrations/status";
import type { DbClient } from "@/lib/supabase/server";
import type { JobHandler } from "@/services/jobs/types";

/** Which recorded runs count as this provider's activity. */
const WORKFLOWS: Partial<Record<IntegrationProvider, string[]>> = {
  hubspot: ["crm_sync"],
  gmail: ["email_delivery", "gmail_ingestion"],
  google_calendar: ["appointment_scheduling"],
};

export type ActivityPoint = {
  at: string;
  simulated: boolean;
  href: string | null;
  error?: string | null;
};

export type IntegrationCard = {
  provider: IntegrationProvider;
  state: IntegrationState;
  config: IntegrationConfig;
  /** Set by the last connection test (never a secret). */
  accountLabel: string | null;
  lastTestAt: string | null;
  lastTestError: string | null;
  lastSuccess: ActivityPoint | null;
  /** Shown only when it is newer than the last success. */
  lastFailure: ActivityPoint | null;
  testable: boolean;
  testRunning: boolean;
};

type Run = {
  id: string;
  workflow_key: string;
  status: string;
  error: string | null;
  started_at: string;
  is_simulated: boolean;
};

const runPoint = (r: Run): ActivityPoint => ({
  at: r.started_at,
  simulated: r.is_simulated,
  href: `/app/workflows/${r.workflow_key}?run=${r.id}`,
  error: r.error,
});

async function activityFor(
  ctx: Ctx,
  provider: IntegrationProvider,
  live: boolean,
): Promise<{ success: ActivityPoint | null; failure: ActivityPoint | null }> {
  const ws = ctx.workspace.id;
  if (provider === "anthropic") {
    const { data, error } = await ctx.supabase
      .from("ai_usage_events")
      .select("success, error_code, is_simulated, created_at")
      .eq("workspace_id", ws)
      .eq("is_simulated", !live)
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) throw toAppError(error);
    const ok = data.find((e) => e.success);
    const bad = data.find((e) => !e.success);
    return {
      success: ok ? { at: ok.created_at, simulated: ok.is_simulated, href: null } : null,
      failure: bad
        ? {
            at: bad.created_at,
            simulated: bad.is_simulated,
            href: null,
            error: bad.error_code ? `AI call failed (${bad.error_code}).` : "AI call failed.",
          }
        : null,
    };
  }
  let query = ctx.supabase
    .from("workflow_executions")
    .select("id, workflow_key, status, error, started_at, is_simulated")
    .eq("workspace_id", ws)
    .in("status", ["succeeded", "failed", "needs_review"])
    .order("started_at", { ascending: false })
    .limit(20);
  query =
    provider === "n8n"
      ? query.eq("driver", "n8n")
      : query.in("workflow_key", WORKFLOWS[provider]!).eq("is_simulated", !live);
  const { data, error } = await query;
  if (error) throw toAppError(error);
  const ok = data.find((r) => r.status === "succeeded");
  const bad = data.find((r) => r.status !== "succeeded");
  return { success: ok ? runPoint(ok) : null, failure: bad ? runPoint(bad) : null };
}

/**
 * The integration center's cards. The state comes from the server
 * configuration first and the last live test second, so nothing reads
 * "Connected" unless it is configured, switched on and passed a live test.
 * Only setting names are returned, never their values.
 */
export async function listIntegrations(ctx: Ctx): Promise<IntegrationCard[]> {
  const env = serverEnv();
  const ws = { id: ctx.workspace.id, isDemo: ctx.isDemo };
  const [{ data: rows, error }, { data: jobs, error: jobsError }] = await Promise.all([
    ctx.supabase
      .from("integrations")
      .select("provider, mode, status, account_label, last_test_at, last_error")
      .eq("workspace_id", ws.id),
    ctx.supabase
      .from("automation_jobs")
      .select("payload")
      .eq("workspace_id", ws.id)
      .eq("type", "integration.test")
      .in("status", ["queued", "running"]),
  ]);
  if (error) throw toAppError(error);
  if (jobsError) throw toAppError(jobsError);
  const running = new Set(jobs.map((j) => (j.payload as { provider?: string } | null)?.provider));

  return Promise.all(
    INTEGRATION_PROVIDERS.map(async (provider): Promise<IntegrationCard> => {
      const config = integrationConfig(provider, env, ws);
      const row = rows.find((r) => r.provider === provider) ?? null;
      // A demo row's result only counts in a demo workspace, a live one only when live.
      const test =
        row && (row.mode === "demo") === (config.state === "demo")
          ? { mode: row.mode, status: row.status, lastTestAt: row.last_test_at }
          : null;
      const state = integrationState(config, test);
      const live = config.state === "ready";
      const { success, failure } = await activityFor(ctx, provider, live);
      return {
        provider,
        state,
        config,
        accountLabel: test ? row!.account_label : null,
        lastTestAt: test?.lastTestAt ?? null,
        lastTestError: test && state === "error" ? row!.last_error : null,
        lastSuccess: success,
        lastFailure: failure && (!success || failure.at > success.at) ? failure : null,
        testable: config.state === "demo" || config.state === "ready",
        testRunning: running.has(provider),
      };
    }),
  );
}

/** "Test connection" (admins): queues one read-only test of the provider. */
export async function requestIntegrationTest(
  ctx: Ctx,
  provider: string,
): Promise<{ jobId: string; reused: boolean }> {
  if (!ctx.can("workspace.manage"))
    throw new AppError("forbidden", "Only admins can test integrations.");
  if (!isIntegrationProvider(provider)) throw new AppError("invalid_input", "Unknown integration.");
  const config = integrationConfig(provider, serverEnv(), {
    id: ctx.workspace.id,
    isDemo: ctx.isDemo,
  });
  if (config.state !== "demo" && config.state !== "ready")
    throw new AppError("invalid_state", "Configure this integration before testing it.");
  const { data, error } = await ctx.supabase.rpc("request_integration_test", {
    p_workspace_id: ctx.workspace.id,
    p_provider: provider,
  });
  if (error) throw toAppError(error);
  const r = data as { job_id: string; reused: boolean };
  return { jobId: r.job_id, reused: r.reused };
}

/** Runs one connection test and records its result (status, time, sanitized error). */
export const integrationTestHandler: JobHandler = async (db: DbClient, job, deps) => {
  const provider = (job.payload as { provider?: unknown } | null)?.provider;
  if (!isIntegrationProvider(provider))
    return { status: "succeeded", summary: "Unknown integration" };
  const { data: workspace, error } = await db
    .from("workspaces")
    .select("id, is_demo")
    .eq("id", job.workspace_id)
    .single();
  if (error) throw error;
  const ws = { id: workspace.id, isDemo: workspace.is_demo };
  const result: ConnectionTestResult = deps.connectionTest
    ? await deps.connectionTest(provider, ws)
    : await testConnection(provider, serverEnv(), ws);

  if (result.kind === "skipped") return { status: "succeeded", summary: result.message };
  const ok = result.kind === "demo" || (result.kind === "live" && result.ok);
  const { error: recordError } = await db.rpc("record_integration_test", {
    p_workspace_id: job.workspace_id,
    p_provider: provider,
    p_demo: result.kind === "demo",
    p_ok: ok,
    p_message: result.message,
    p_account_label: result.kind === "live" ? (result.accountLabel ?? undefined) : undefined,
  });
  if (recordError) throw recordError;
  return {
    status: "succeeded",
    summary: result.message,
    notify: {
      title: ok ? "Connection test passed" : "Connection test failed",
      body: result.message,
      link: "/app/integrations",
    },
  };
};
