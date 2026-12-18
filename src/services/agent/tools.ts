import "server-only";
import type { z } from "zod";
import type { Ctx } from "@/lib/auth/session";
import { AppError, toAppError } from "@/lib/db/errors";
import { formatToolResult, type UntrustedText } from "@/lib/ai/agent/history";
import {
  AGENT_TOOLS,
  isAgentTool,
  type AgentToolName,
  type listLeadsInput,
} from "@/lib/ai/agent/tools";
import type {
  AssessmentData,
  CategoryData,
  LeadData,
  LeadSummary,
  ListLeadsData,
  PipelineStatsData,
  QueuedData,
} from "@/lib/ai/agent/data";
import { SCORE_CATEGORIES } from "@/lib/scoring";
import { logger } from "@/lib/logger";
import { defaultTone, requestDraft } from "@/services/email/drafts";
import { getLeadDetail, type AssessmentView } from "@/services/leads/detail";
import { requestQualification } from "@/services/qualification/qualification";

export type ToolRef = { id: string; name: string };

export type ToolOutcome = {
  status: "succeeded" | "failed" | "denied";
  /** What the model receives (JSON data, then wrapped untrusted text). */
  content: string;
  /** One line for people and the log. */
  summary: string;
  /** Leads the result is about, so the UI can link to them. */
  refs: ToolRef[];
  /** A background job the tool queued (draft or qualification). */
  jobId?: string;
};

const STATS_ROW_LIMIT = 5000;

/** Escapes a search term for a PostgREST `ilike` inside `or()` (as searchLeads does). */
function likeFilter(term: string): string {
  const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  return `"${like.replace(/"/g, '\\"')}"`;
}

const one = <T>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

async function listLeadsTool(
  ctx: Ctx,
  input: z.infer<typeof listLeadsInput>,
): Promise<{ data: ListLeadsData; refs: ToolRef[] }> {
  const limit = input.limit ?? 10;
  let q = ctx.supabase
    .from("leads")
    .select(
      "id, full_name, job_title, company_name, qualification, ai_score, score_overridden, pipeline_stage, received_at, last_activity_at, company:companies!leads_workspace_id_company_id_fkey(name), lead_assessments(next_action, is_simulated, created_at)",
      { count: "exact" },
    )
    .eq("workspace_id", ctx.workspace.id)
    .is("archived_at", null);
  if (input.qualification?.length) q = q.in("qualification", input.qualification);
  if (input.stages?.length) q = q.in("pipeline_stage", input.stages);
  if (input.min_score !== undefined) q = q.gte("ai_score", input.min_score);
  if (input.search) {
    const f = likeFilter(input.search);
    q = q.or(`full_name.ilike.${f},company_name.ilike.${f}`);
  }
  q =
    input.sort === "recent"
      ? q.order("received_at", { ascending: false })
      : q
          .order("ai_score", { ascending: false, nullsFirst: false })
          .order("received_at", { ascending: false });
  const { data, error, count } = await q
    .order("created_at", { referencedTable: "lead_assessments", ascending: false })
    .limit(1, { referencedTable: "lead_assessments" })
    .limit(limit);
  if (error) throw toAppError(error);

  const leads: LeadSummary[] = (data ?? []).map((r) => {
    const latest = one(r.lead_assessments);
    return {
      id: r.id,
      name: r.full_name,
      title: r.job_title,
      company: r.company_name ?? one(r.company)?.name ?? null,
      label: r.qualification,
      score: r.ai_score,
      score_simulated: r.ai_score !== null && (latest?.is_simulated ?? false),
      score_overridden: r.score_overridden,
      stage: r.pipeline_stage,
      next_action: latest?.next_action ?? null,
      received_at: r.received_at,
      last_activity_at: r.last_activity_at,
    };
  });
  return {
    data: { total: count ?? leads.length, returned: leads.length, leads },
    refs: leads.map((l) => ({ id: l.id, name: l.name })),
  };
}

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

/** Category scores as stored (older rows may omit evidence or unknowns). */
function categoriesOf(a: AssessmentView): CategoryData[] {
  if (!a.categories) return [];
  return SCORE_CATEGORIES.flatMap(({ key, label, max }) => {
    const c = (a.categories as Record<string, Partial<Record<string, unknown>> | undefined>)[key];
    if (!c || typeof c.score !== "number") return [];
    return [
      {
        key,
        label,
        score: c.score,
        max: typeof c.max === "number" ? c.max : max,
        evidence: strings(c.evidence),
        unknowns: strings(c.unknowns),
      },
    ];
  });
}

async function assessmentTool(ctx: Ctx, leadId: string) {
  const d = await getLeadDetail(ctx, leadId);
  const latest = d.assessments[0] ?? null;
  const priorAi =
    latest?.kind === "override" ? (d.assessments.find((a) => a.kind === "ai") ?? null) : null;
  const data: AssessmentData = {
    lead: {
      id: d.id,
      name: d.fullName,
      company: d.company?.name ?? d.companyName,
      label: d.qualification,
      score: d.aiScore,
    },
    assessment: latest && {
      kind: latest.kind,
      total_score: latest.totalScore,
      label: latest.label,
      needs_review: latest.needsReview,
      confidence: latest.confidence,
      categories: categoriesOf(latest),
      summary: latest.summary,
      strengths: latest.strengths,
      risks: latest.risks,
      missing_info: latest.missingInfo,
      next_action: latest.nextAction,
      override_reason: latest.overrideReason,
      is_simulated: latest.isSimulated,
      model: latest.model,
      created_at: latest.createdAt,
    },
    ai_assessment_before_override: priorAi && {
      total_score: priorAi.totalScore,
      label: priorAi.label,
      created_at: priorAi.createdAt,
    },
  };
  return { data, refs: [{ id: d.id, name: d.fullName }] };
}

async function leadTool(ctx: Ctx, leadId: string) {
  const d = await getLeadDetail(ctx, leadId);
  if (d.archivedAt) throw new AppError("not_found", "That lead is archived.");
  const data: LeadData = {
    id: d.id,
    name: d.fullName,
    title: d.jobTitle,
    source: d.source,
    stage: d.pipelineStage,
    label: d.qualification,
    score: d.aiScore,
    budget: d.budget,
    urgency: d.urgency,
    received_at: d.receivedAt,
    last_activity_at: d.lastActivityAt,
    company: d.company
      ? {
          name: d.company.name,
          domain: d.company.domain,
          industry: d.company.industry,
          size: d.company.sizeBand,
          location: d.company.location,
        }
      : d.companyName
        ? { name: d.companyName, domain: null, industry: null, size: null, location: null }
        : null,
    stage_history: d.stageEvents
      .slice(0, 10)
      .map((e) => ({ from: e.fromStage, to: e.toStage, at: e.createdAt })),
    notes_count: d.notes.length,
    drafts: d.drafts
      .slice(0, 5)
      .map((x) => ({ subject: x.subject, status: x.status, created_at: x.createdAt })),
    research: d.researchRun && {
      status: d.researchRun.status,
      is_simulated: d.researchRun.isSimulated,
      created_at: d.researchRun.createdAt,
    },
  };
  // Third-party text goes to the model wrapped, never as part of our data.
  const untrusted: UntrustedText[] = [];
  if (d.message)
    untrusted.push({ label: "message the lead submitted", text: d.message.slice(0, 3000) });
  if (d.company?.description)
    untrusted.push({ label: "company description", text: d.company.description.slice(0, 1500) });
  const f = d.researchRun?.findings;
  if (f?.summary) {
    const facts = [f.summary, ...f.signals.map((s) => `Signal: ${s.fact}`)].join("\n");
    untrusted.push({
      label: "company research findings (from public web pages)",
      text: facts.slice(0, 3000),
    });
  }
  for (const n of d.notes.slice(0, 5))
    untrusted.push({ label: "note by a team member", text: n.body.slice(0, 1000) });
  return { data, untrusted, refs: [{ id: d.id, name: d.fullName }] };
}

async function pipelineStatsTool(ctx: Ctx, periodDays: number | undefined) {
  const ws = ctx.workspace.id;
  let leadsQ = ctx.supabase
    .from("leads")
    .select("qualification, ai_score, pipeline_stage")
    .eq("workspace_id", ws)
    .is("archived_at", null)
    .limit(STATS_ROW_LIMIT);
  if (periodDays)
    leadsQ = leadsQ.gte(
      "received_at",
      new Date(Date.now() - periodDays * 86_400_000).toISOString(),
    );
  const [leads, drafts, simulated] = await Promise.all([
    leadsQ,
    ctx.supabase
      .from("email_drafts")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", ws)
      .eq("status", "pending_approval"),
    ctx.supabase
      .from("lead_assessments")
      .select("lead_id", { count: "exact", head: true })
      .eq("workspace_id", ws)
      .eq("kind", "ai")
      .eq("is_simulated", true),
  ]);
  for (const r of [leads, drafts, simulated]) if (r.error) throw toAppError(r.error);
  const rows = leads.data ?? [];
  const byStage: Record<string, number> = {};
  const byLabel: Record<string, number> = {};
  let sum = 0;
  let scored = 0;
  for (const r of rows) {
    byStage[r.pipeline_stage] = (byStage[r.pipeline_stage] ?? 0) + 1;
    byLabel[r.qualification] = (byLabel[r.qualification] ?? 0) + 1;
    if (r.ai_score !== null) {
      sum += r.ai_score;
      scored++;
    }
  }
  const data: PipelineStatsData = {
    period_days: periodDays ?? null,
    open_leads: rows.length,
    by_stage: byStage,
    by_label: byLabel,
    average_score: scored ? Math.round(sum / scored) : null,
    scored_leads: scored,
    simulated_scores: simulated.count ?? 0,
    needs_review: byLabel.needs_review ?? 0,
    drafts_pending_approval: drafts.count ?? 0,
    truncated: rows.length >= STATS_ROW_LIMIT,
  };
  return { data };
}

async function leadName(ctx: Ctx, leadId: string): Promise<string> {
  const { data, error } = await ctx.supabase
    .from("leads")
    .select("full_name")
    .eq("workspace_id", ctx.workspace.id)
    .eq("id", leadId)
    .maybeSingle();
  if (error) throw toAppError(error);
  if (!data) throw new AppError("not_found", "That lead doesn't exist in this workspace.");
  return data.full_name;
}

async function draftTool(ctx: Ctx, input: { lead_id: string; tone?: string }, toolUseId: string) {
  const name = await leadName(ctx, input.lead_id);
  const tone =
    (input.tone as Awaited<ReturnType<typeof defaultTone>> | undefined) ?? (await defaultTone(ctx));
  const r = await requestDraft(ctx, { leadId: input.lead_id, tone }, `agent:${toolUseId}`);
  const data: QueuedData = {
    lead: { id: input.lead_id, name },
    job_id: r.jobId,
    status: r.reused ? "already_queued" : "queued",
    note: "The draft will appear in Email as pending approval. Nothing is sent until a person approves it.",
  };
  return { data, refs: [{ id: input.lead_id, name }], jobId: r.reused ? undefined : r.jobId };
}

async function qualifyTool(ctx: Ctx, leadId: string, toolUseId: string) {
  const name = await leadName(ctx, leadId);
  const r = await requestQualification(ctx, leadId, `agent:${toolUseId}`);
  const data: QueuedData = {
    lead: { id: leadId, name },
    job_id: r.jobId,
    status: r.reused ? "already_queued" : "queued",
    note: "The qualification run happens in the background; the new score shows on the lead's page.",
  };
  return { data, refs: [{ id: leadId, name }], jobId: r.reused ? undefined : r.jobId };
}

function summarize(name: AgentToolName, data: unknown): string {
  switch (name) {
    case "list_leads": {
      const d = data as ListLeadsData;
      return `${d.returned} of ${d.total} matching leads`;
    }
    case "get_lead":
      return `Details for ${(data as LeadData).name}`;
    case "get_assessment": {
      const d = data as AssessmentData;
      return d.assessment
        ? `${d.lead.name}: ${d.assessment.total_score} (${d.assessment.label})`
        : `${d.lead.name}: not assessed yet`;
    }
    case "pipeline_stats":
      return `${(data as PipelineStatsData).open_leads} open leads`;
    case "draft_email":
    case "request_qualification": {
      const d = data as QueuedData;
      const what = name === "draft_email" ? "Draft" : "Qualification";
      return `${what} ${d.status === "queued" ? "queued" : "already queued"} for ${d.lead.name}`;
    }
  }
}

const SAFE_ERRORS: Partial<Record<AppError["kind"], string>> = {
  not_found: "No such lead in this workspace.",
  forbidden: "Your role can't do that.",
  invalid_state: "That isn't possible for this lead right now.",
  rate_limited: "The AI run limit for this workspace was reached. Try again later.",
};

/**
 * Runs one tool call the model asked for: unknown tools and invalid input are
 * refused, the caller's role is checked, and errors come back as a short
 * message (never a stack or a database error).
 */
export async function runTool(
  ctx: Ctx,
  call: { id: string; name: string; input: unknown },
): Promise<ToolOutcome> {
  const fail = (status: "failed" | "denied", message: string): ToolOutcome => ({
    status,
    content: message,
    summary: message,
    refs: [],
  });
  if (!isAgentTool(call.name))
    return fail("denied", `There is no tool named "${call.name.slice(0, 64)}".`);
  const def = AGENT_TOOLS[call.name];
  if (!ctx.can(def.permission)) return fail("denied", "Your role can't use this tool.");
  const parsed = def.input.safeParse(call.input ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(
      "failed",
      `Invalid input${issue ? ` (${issue.path.join(".") || "input"}: ${issue.message})` : ""}.`,
    );
  }

  try {
    const input = parsed.data as unknown;
    let result: { data: unknown; untrusted?: UntrustedText[]; refs?: ToolRef[]; jobId?: string };
    switch (call.name) {
      case "list_leads":
        result = await listLeadsTool(ctx, input as z.infer<typeof listLeadsInput>);
        break;
      case "get_lead":
        result = await leadTool(ctx, (input as { lead_id: string }).lead_id);
        break;
      case "get_assessment":
        result = await assessmentTool(ctx, (input as { lead_id: string }).lead_id);
        break;
      case "pipeline_stats":
        result = await pipelineStatsTool(ctx, (input as { period_days?: number }).period_days);
        break;
      case "draft_email":
        result = await draftTool(ctx, input as { lead_id: string; tone?: string }, call.id);
        break;
      case "request_qualification":
        result = await qualifyTool(ctx, (input as { lead_id: string }).lead_id, call.id);
        break;
    }
    return {
      status: "succeeded",
      content: formatToolResult(result.data, result.untrusted),
      summary: summarize(call.name, result.data),
      refs: result.refs ?? [],
      jobId: result.jobId,
    };
  } catch (error) {
    const e = error instanceof AppError ? error : toAppError(null);
    if (!(error instanceof AppError)) logger.error("agent.tool_failed", { tool: call.name, error });
    const message = SAFE_ERRORS[e.kind] ?? "The tool failed. Try again later.";
    return fail(e.kind === "forbidden" ? "denied" : "failed", message);
  }
}
