import "server-only";
import type { Ctx } from "@/lib/auth/session";
import { toAppError } from "@/lib/db/errors";
import { agentModelFor } from "@/lib/ai/agent/registry";
import { AGENT_CANNOT, AGENT_TOOL_NAMES, AGENT_TOOLS } from "@/lib/ai/agent/tools";
import { parseFindings } from "@/lib/research/findings";

const DAY = 86_400_000;
export const USAGE_WINDOW_DAYS = 30;
const USAGE_ROW_LIMIT = 10_000;

const JOB_LABELS: Record<string, string> = {
  "lead.qualify": "Research & qualification",
  "ai.email_draft": "Email draft",
  "email.send": "Email delivery",
};

export type AgentStatus = "working" | "attention" | "idle";

export type AgentOverview = {
  mode: { simulated: boolean; reason: string; model: string };
  canChat: boolean;
  status: AgentStatus;
  processed: { assessedLeads: number; openLeads: number; assessments30d: number };
  tasks: {
    queued: number;
    running: number;
    failed24h: number;
    items: {
      id: string;
      label: string;
      status: string;
      attempts: number;
      lead: { id: string; name: string } | null;
      createdAt: string;
    }[];
  };
  usage: {
    windowDays: number;
    byTask: {
      task: string;
      calls: number;
      failures: number;
      inputTokens: number;
      outputTokens: number;
      costUsd: number;
      simulatedCalls: number;
    }[];
    totalCalls: number;
    totalCostUsd: number;
    allSimulated: boolean;
    truncated: boolean;
  };
  runs: {
    id: string;
    status: string;
    isSimulated: boolean;
    durationMs: number | null;
    startedAt: string;
    lead: { id: string; name: string } | null;
  }[];
  research: {
    id: string;
    company: string;
    summary: string;
    signals: number;
    isSimulated: boolean;
    createdAt: string;
  }[];
  review: {
    leads: { id: string; name: string; company: string | null }[];
    leadsCount: number;
    drafts: { id: string; subject: string; lead: string | null }[];
    draftsCount: number;
    runsCount: number;
  };
  toolCalls: {
    id: string;
    tool: string;
    status: string;
    summary: string | null;
    durationMs: number | null;
    isSimulated: boolean;
    mine: boolean;
    createdAt: string;
  }[];
  conversations: { id: string; title: string; isSimulated: boolean; updatedAt: string }[];
  tools: { name: string; label: string; effect: string }[];
  cannot: readonly string[];
  /** A cold lead's name for the "why cold?" suggestion, when one exists. */
  coldLead: string | null;
};

const one = <T>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export async function getAgentOverview(ctx: Ctx): Promise<AgentOverview> {
  const ws = ctx.workspace.id;
  const now = Date.now();
  const since30 = new Date(now - USAGE_WINDOW_DAYS * DAY).toISOString();
  const since24h = new Date(now - DAY).toISOString();
  const db = ctx.supabase;

  const [
    open,
    assessed,
    assessments,
    jobs,
    failed,
    usage,
    runs,
    research,
    reviewLeads,
    drafts,
    reviewRuns,
    toolCalls,
    conversations,
    cold,
  ] = await Promise.all([
    db
      .from("leads")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", ws)
      .is("archived_at", null),
    db
      .from("leads")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", ws)
      .is("archived_at", null)
      .not("last_assessed_at", "is", null),
    db
      .from("lead_assessments")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", ws)
      .eq("kind", "ai")
      .gte("created_at", since30),
    db
      .from("automation_jobs")
      .select("id, type, status, attempts, created_at, leads(id, full_name)")
      .eq("workspace_id", ws)
      .in("status", ["queued", "running"])
      .order("created_at", { ascending: true })
      .limit(20),
    db
      .from("automation_jobs")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", ws)
      .in("status", ["failed", "dead", "needs_review"])
      .gte("updated_at", since24h),
    db
      .from("ai_usage_events")
      .select(
        "request_type, success, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, estimated_cost_usd, is_simulated",
      )
      .eq("workspace_id", ws)
      .gte("created_at", since30)
      .limit(USAGE_ROW_LIMIT),
    db
      .from("workflow_executions")
      .select("id, status, is_simulated, duration_ms, started_at, leads(id, full_name)")
      .eq("workspace_id", ws)
      .eq("workflow_key", "research_qualification")
      .order("started_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(6),
    db
      .from("company_research")
      .select("id, findings, is_simulated, created_at, companies(name)")
      .eq("workspace_id", ws)
      .eq("status", "completed")
      .order("created_at", { ascending: false })
      .limit(4),
    db
      .from("leads")
      .select("id, full_name, company_name", { count: "exact" })
      .eq("workspace_id", ws)
      .is("archived_at", null)
      .eq("qualification", "needs_review")
      .order("received_at", { ascending: false })
      .limit(4),
    db
      .from("email_drafts")
      .select("id, subject, leads(full_name)", { count: "exact" })
      .eq("workspace_id", ws)
      .eq("status", "pending_approval")
      .order("created_at", { ascending: false })
      .limit(4),
    db
      .from("workflow_executions")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", ws)
      .eq("status", "needs_review"),
    db
      .from("agent_tool_calls")
      .select("id, tool_name, status, summary, duration_ms, is_simulated, user_id, created_at")
      .eq("workspace_id", ws)
      .order("created_at", { ascending: false })
      .limit(8),
    db
      .from("agent_conversations")
      .select("id, title, is_simulated, updated_at")
      .eq("workspace_id", ws)
      .eq("user_id", ctx.user.id)
      .order("updated_at", { ascending: false })
      .limit(8),
    db
      .from("leads")
      .select("full_name")
      .eq("workspace_id", ws)
      .is("archived_at", null)
      .eq("qualification", "cold")
      .not("ai_score", "is", null)
      .order("ai_score", { ascending: true })
      .limit(1)
      .maybeSingle(),
  ]);
  for (const r of [
    open,
    assessed,
    assessments,
    jobs,
    failed,
    usage,
    runs,
    research,
    reviewLeads,
    drafts,
    reviewRuns,
    toolCalls,
    conversations,
    cold,
  ]) {
    if (r.error) throw toAppError(r.error);
  }

  const byTask = new Map<string, AgentOverview["usage"]["byTask"][number]>();
  for (const u of usage.data ?? []) {
    const row = byTask.get(u.request_type) ?? {
      task: u.request_type,
      calls: 0,
      failures: 0,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      simulatedCalls: 0,
    };
    row.calls++;
    if (!u.success) row.failures++;
    row.inputTokens += u.input_tokens + u.cache_read_tokens + u.cache_write_tokens;
    row.outputTokens += u.output_tokens;
    row.costUsd += Number(u.estimated_cost_usd);
    if (u.is_simulated) row.simulatedCalls++;
    byTask.set(u.request_type, row);
  }
  const usageRows = [...byTask.values()].sort((a, b) => b.calls - a.calls);
  const totalCalls = usageRows.reduce((s, r) => s + r.calls, 0);

  const choice = agentModelFor({ isDemo: ctx.isDemo });
  const queued = (jobs.data ?? []).filter((j) => j.status === "queued").length;
  const running = (jobs.data ?? []).filter((j) => j.status === "running").length;
  const reviewCount = (reviewLeads.count ?? 0) + (drafts.count ?? 0) + (reviewRuns.count ?? 0);
  const status: AgentStatus =
    running + queued > 0
      ? "working"
      : (failed.count ?? 0) > 0 || reviewCount > 0
        ? "attention"
        : "idle";

  return {
    mode: { simulated: choice.model.simulated, reason: choice.reason, model: choice.modelId },
    canChat: ctx.can("ai.run"),
    status,
    processed: {
      assessedLeads: assessed.count ?? 0,
      openLeads: open.count ?? 0,
      assessments30d: assessments.count ?? 0,
    },
    tasks: {
      queued,
      running,
      failed24h: failed.count ?? 0,
      items: (jobs.data ?? []).map((j) => {
        const lead = one(j.leads);
        return {
          id: j.id,
          label: JOB_LABELS[j.type] ?? j.type,
          status: j.status,
          attempts: j.attempts,
          lead: lead ? { id: lead.id, name: lead.full_name } : null,
          createdAt: j.created_at,
        };
      }),
    },
    usage: {
      windowDays: USAGE_WINDOW_DAYS,
      byTask: usageRows,
      totalCalls,
      totalCostUsd: usageRows.reduce((s, r) => s + r.costUsd, 0),
      allSimulated: totalCalls > 0 && usageRows.every((r) => r.simulatedCalls === r.calls),
      truncated: (usage.data?.length ?? 0) >= USAGE_ROW_LIMIT,
    },
    runs: (runs.data ?? []).map((r) => {
      const lead = one(r.leads);
      return {
        id: r.id,
        status: r.status,
        isSimulated: r.is_simulated,
        durationMs: r.duration_ms,
        startedAt: r.started_at,
        lead: lead ? { id: lead.id, name: lead.full_name } : null,
      };
    }),
    research: (research.data ?? []).flatMap((r) => {
      const f = parseFindings(r.findings);
      if (!f?.summary) return [];
      return [
        {
          id: r.id,
          company: one(r.companies)?.name ?? "Company",
          summary: f.summary,
          signals: f.signals.length,
          isSimulated: r.is_simulated,
          createdAt: r.created_at,
        },
      ];
    }),
    review: {
      leads: (reviewLeads.data ?? []).map((l) => ({
        id: l.id,
        name: l.full_name,
        company: l.company_name,
      })),
      leadsCount: reviewLeads.count ?? 0,
      drafts: (drafts.data ?? []).map((d) => ({
        id: d.id,
        subject: d.subject,
        lead: one(d.leads)?.full_name ?? null,
      })),
      draftsCount: drafts.count ?? 0,
      runsCount: reviewRuns.count ?? 0,
    },
    toolCalls: (toolCalls.data ?? []).map((t) => ({
      id: t.id,
      tool: t.tool_name,
      status: t.status,
      summary: t.summary,
      durationMs: t.duration_ms,
      isSimulated: t.is_simulated,
      mine: t.user_id === ctx.user.id,
      createdAt: t.created_at,
    })),
    conversations: (conversations.data ?? []).map((c) => ({
      id: c.id,
      title: c.title,
      isSimulated: c.is_simulated,
      updatedAt: c.updated_at,
    })),
    tools: AGENT_TOOL_NAMES.map((name) => ({
      name,
      label: AGENT_TOOLS[name].label,
      effect: AGENT_TOOLS[name].effect,
    })),
    cannot: AGENT_CANNOT,
    coldLead: cold.data?.full_name ?? null,
  };
}
