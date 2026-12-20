import "server-only";
import type { Ctx } from "@/lib/auth/session";
import { toAppError } from "@/lib/db/errors";
import { serverEnv } from "@/lib/env/server";
import {
  INTEGRATION_PROVIDERS,
  integrationConfig,
  integrationState,
} from "@/lib/integrations/status";
import {
  BOOKED_STATUSES,
  acquisition,
  funnel,
  kpis,
  qualificationSplit,
  scoreDistribution,
  sources,
  within,
  type AcquisitionPoint,
  type FunnelStep,
  type Kpi,
  type LeadRow,
  type ScoreBin,
  type SourceRow,
  type SplitPart,
} from "@/lib/analytics/metrics";
import type { DashboardActivity, PendingAction } from "@/lib/analytics/activity";
import { parseRange, type ParsedRange, type Period } from "@/lib/analytics/period";

/** Rows read per query; a period that hits it says so instead of under-counting silently. */
const ROW_LIMIT = 10_000;

export async function workspaceTimeZone(ctx: Ctx): Promise<string> {
  const { data, error } = await ctx.supabase
    .from("workspace_settings")
    .select("timezone")
    .eq("workspace_id", ctx.workspace.id)
    .maybeSingle();
  if (error) throw toAppError(error);
  return data?.timezone ?? "UTC";
}

export async function resolvePeriod(
  ctx: Ctx,
  params: { range?: string | string[]; from?: string | string[]; to?: string | string[] },
): Promise<ParsedRange> {
  return parseRange(params, new Date(), await workspaceTimeZone(ctx));
}

export type DashboardAnalytics = {
  period: Period;
  kpis: Kpi[];
  acquisition: AcquisitionPoint[];
  split: { total: number; parts: SplitPart[] };
  sources: SourceRow[];
  funnel: FunnelStep[];
  scores: ScoreBin[];
  /** Any query reached ROW_LIMIT; numbers may be incomplete. */
  truncated: boolean;
  /** Scores in this period came from the simulated AI provider. */
  simulatedScores: boolean;
};

export async function getDashboardAnalytics(ctx: Ctx, period: Period): Promise<DashboardAnalytics> {
  const ws = ctx.workspace.id;
  const from = period.prevFrom.toISOString();
  const to = period.to.toISOString();
  const [leads, events, appointments, executions, approvals, earliest, simulated] =
    await Promise.all([
      ctx.supabase
        .from("leads")
        .select("id, received_at, source, qualification, ai_score, pipeline_stage")
        .eq("workspace_id", ws)
        .is("archived_at", null)
        .gte("received_at", from)
        .lt("received_at", to)
        .limit(ROW_LIMIT),
      // Every event of a lead received in the period happened after it arrived.
      ctx.supabase
        .from("pipeline_events")
        .select("lead_id, to_stage")
        .eq("workspace_id", ws)
        .gte("created_at", period.from.toISOString())
        .limit(ROW_LIMIT),
      ctx.supabase
        .from("appointments")
        .select("created_at, status")
        .eq("workspace_id", ws)
        .gte("created_at", from)
        .lt("created_at", to)
        .limit(ROW_LIMIT),
      ctx.supabase
        .from("workflow_executions")
        .select("started_at, status")
        .eq("workspace_id", ws)
        .gte("started_at", from)
        .lt("started_at", to)
        .limit(ROW_LIMIT),
      ctx.supabase
        .from("email_drafts")
        .select("id", { count: "exact", head: true })
        .eq("workspace_id", ws)
        .eq("status", "pending_approval"),
      ctx.supabase
        .from("leads")
        .select("received_at")
        .eq("workspace_id", ws)
        .is("archived_at", null)
        .order("received_at", { ascending: true })
        .limit(1)
        .maybeSingle(),
      ctx.supabase
        .from("lead_assessments")
        .select("id", { count: "exact", head: true })
        .eq("workspace_id", ws)
        .eq("is_simulated", true)
        .gte("created_at", period.from.toISOString())
        .lt("created_at", to),
    ]);
  for (const r of [leads, events, appointments, executions, approvals, earliest, simulated]) {
    if (r.error) throw toAppError(r.error);
  }

  const leadRows: LeadRow[] = (leads.data ?? []).map((l) => ({
    id: l.id,
    receivedAt: l.received_at,
    source: l.source,
    qualification: l.qualification,
    aiScore: l.ai_score,
    stage: l.pipeline_stage,
  }));
  const current = leadRows.filter((l) => within(l.receivedAt, period.from, period.to));
  const currentIds = new Set(current.map((l) => l.id));
  const stageEvents = (events.data ?? [])
    .filter((e) => currentIds.has(e.lead_id))
    .map((e) => ({ leadId: e.lead_id, toStage: e.to_stage }));

  return {
    period,
    kpis: kpis({
      period,
      leads: leadRows,
      appointments: (appointments.data ?? []).map((a) => ({
        createdAt: a.created_at,
        status: a.status,
      })),
      executions: (executions.data ?? []).map((e) => ({
        startedAt: e.started_at,
        status: e.status,
      })),
      pendingApprovals: approvals.count ?? 0,
      dataSince: earliest.data?.received_at ?? null,
    }),
    acquisition: acquisition(current, period),
    split: qualificationSplit(current),
    sources: sources(current),
    funnel: funnel(current, stageEvents),
    scores: scoreDistribution(current),
    truncated: [leads.data, events.data, appointments.data, executions.data].some(
      (rows) => (rows?.length ?? 0) >= ROW_LIMIT,
    ),
    simulatedScores: (simulated.count ?? 0) > 0,
  };
}

// ─── Activity panels (not tied to the period) ───────────────────────────────

const one = <T>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export async function getDashboardActivity(ctx: Ctx): Promise<DashboardActivity> {
  const ws = ctx.workspace.id;
  const now = new Date().toISOString();
  const [recent, recs, meetings, runs, drafts, unknown, reviewLeads, reviewRuns, integrations] =
    await Promise.all([
      ctx.supabase
        .from("leads")
        .select("id, full_name, company_name, source, qualification, ai_score, received_at")
        .eq("workspace_id", ws)
        .is("archived_at", null)
        .order("received_at", { ascending: false })
        .limit(6),
      ctx.supabase
        .from("leads")
        .select(
          "id, full_name, company_name, ai_score, qualification, pipeline_stage, lead_assessments(next_action, is_simulated, created_at)",
        )
        .eq("workspace_id", ws)
        .is("archived_at", null)
        .in("qualification", ["hot", "warm"])
        .in("pipeline_stage", ["new", "researching", "qualified", "contacted"])
        .order("ai_score", { ascending: false, nullsFirst: false })
        .order("created_at", { referencedTable: "lead_assessments", ascending: false })
        .limit(1, { referencedTable: "lead_assessments" })
        .limit(4),
      ctx.supabase
        .from("appointments")
        .select("id, title, starts_at, ends_at, timezone, provider, leads(id, full_name)")
        .eq("workspace_id", ws)
        .in("status", [...BOOKED_STATUSES])
        .gte("ends_at", now)
        .order("starts_at", { ascending: true })
        .limit(4),
      ctx.supabase
        .from("workflow_executions")
        .select("id, workflow_key, status, started_at, duration_ms, is_simulated, leads(full_name)")
        .eq("workspace_id", ws)
        .order("started_at", { ascending: false })
        .limit(6),
      ctx.supabase
        .from("email_drafts")
        .select("id, subject, created_at, leads(full_name)", { count: "exact" })
        .eq("workspace_id", ws)
        .eq("status", "pending_approval")
        .order("created_at", { ascending: false })
        .limit(4),
      ctx.supabase
        .from("email_drafts")
        .select("id, subject, updated_at, leads(full_name)", { count: "exact" })
        .eq("workspace_id", ws)
        .eq("status", "delivery_unknown")
        .order("updated_at", { ascending: false })
        .limit(4),
      ctx.supabase
        .from("leads")
        .select("id, full_name, company_name, last_assessed_at, received_at", { count: "exact" })
        .eq("workspace_id", ws)
        .is("archived_at", null)
        .eq("qualification", "needs_review")
        .order("received_at", { ascending: false })
        .limit(4),
      ctx.supabase
        .from("workflow_executions")
        .select("id, workflow_key, error, started_at", { count: "exact" })
        .eq("workspace_id", ws)
        .eq("status", "needs_review")
        .order("started_at", { ascending: false })
        .limit(4),
      ctx.supabase
        .from("integrations")
        .select("provider, mode, status, last_sync_at, last_test_at, last_error")
        .eq("workspace_id", ws),
    ]);
  for (const r of [
    recent,
    recs,
    meetings,
    runs,
    drafts,
    unknown,
    reviewLeads,
    reviewRuns,
    integrations,
  ]) {
    if (r.error) throw toAppError(r.error);
  }

  const pending: PendingAction[] = [
    ...(unknown.data ?? []).map((d) => ({
      kind: "confirm_delivery" as const,
      id: d.id,
      title: d.subject,
      detail: `Delivery unknown · ${one(d.leads)?.full_name ?? "Lead"}`,
      href: `/app/email?draft=${d.id}`,
      at: d.updated_at,
    })),
    ...(drafts.data ?? []).map((d) => ({
      kind: "approve_draft" as const,
      id: d.id,
      title: d.subject,
      detail: `Email draft · ${one(d.leads)?.full_name ?? "Lead"}`,
      href: `/app/email?draft=${d.id}`,
      at: d.created_at,
    })),
    ...(reviewLeads.data ?? []).map((l) => ({
      kind: "review_lead" as const,
      id: l.id,
      title: l.full_name,
      detail: `Qualification needs review${l.company_name ? ` · ${l.company_name}` : ""}`,
      href: `/app/leads/${l.id}`,
      at: l.last_assessed_at ?? l.received_at,
    })),
    ...(reviewRuns.data ?? []).map((r) => ({
      kind: "review_run" as const,
      id: r.id,
      title: r.error ?? "Automation run needs review",
      detail: "Workflow run",
      href: `/app/workflows/${r.workflow_key}?run=${r.id}`,
      at: r.started_at,
    })),
  ];
  // Unclear sends first (a person must say what happened), then newest first.
  pending.sort(
    (a, b) =>
      Number(b.kind === "confirm_delivery") - Number(a.kind === "confirm_delivery") ||
      b.at.localeCompare(a.at),
  );

  return {
    recentLeads: (recent.data ?? []).map((l) => ({
      id: l.id,
      name: l.full_name,
      company: l.company_name,
      source: l.source,
      qualification: l.qualification,
      score: l.ai_score,
      receivedAt: l.received_at,
    })),
    recommendations: (recs.data ?? []).flatMap((l) => {
      const latest = one(l.lead_assessments);
      if (!latest?.next_action) return [];
      return [
        {
          leadId: l.id,
          name: l.full_name,
          company: l.company_name,
          score: l.ai_score,
          qualification: l.qualification,
          stage: l.pipeline_stage,
          action: latest.next_action,
          isSimulated: latest.is_simulated,
          createdAt: latest.created_at,
        },
      ];
    }),
    meetings: (meetings.data ?? []).map((m) => {
      const lead = one(m.leads);
      return {
        id: m.id,
        title: m.title,
        startsAt: m.starts_at,
        endsAt: m.ends_at,
        timeZone: m.timezone,
        provider: m.provider,
        lead: lead ? { id: lead.id, name: lead.full_name } : null,
      };
    }),
    runs: (runs.data ?? []).map((r) => ({
      id: r.id,
      workflowKey: r.workflow_key,
      status: r.status,
      startedAt: r.started_at,
      durationMs: r.duration_ms,
      isSimulated: r.is_simulated,
      lead: one(r.leads)?.full_name ?? null,
    })),
    pending: {
      items: pending.slice(0, 5),
      total:
        (drafts.count ?? 0) +
        (unknown.count ?? 0) +
        (reviewLeads.count ?? 0) +
        (reviewRuns.count ?? 0),
    },
    // Same rules as the integration center: configuration first, then the last live test.
    integrations: INTEGRATION_PROVIDERS.map((provider) => {
      const config = integrationConfig(provider, serverEnv(), { id: ws, isDemo: ctx.isDemo });
      const row = (integrations.data ?? []).find((i) => i.provider === provider);
      const test =
        row && (row.mode === "demo") === (config.state === "demo")
          ? { mode: row.mode, status: row.status, lastTestAt: row.last_test_at }
          : null;
      const status = integrationState(config, test);
      return {
        provider,
        mode: config.state === "demo" ? "demo" : "live",
        status,
        lastSyncAt: test ? row!.last_sync_at : null,
        lastError: status === "error" ? (row?.last_error ?? null) : null,
      };
    }),
  };
}
