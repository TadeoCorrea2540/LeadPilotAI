import "server-only";
import type { Ctx } from "@/lib/auth/session";
import { AppError, toAppError } from "@/lib/db/errors";
import type { CategoryScores, Confidence } from "@/lib/scoring";
import { parseFindings, parseSkipped } from "@/lib/research/findings";
import type { ResearchFindings, SkippedPage } from "@/lib/research/types";
import { recordId } from "@/lib/validation/ids";
import type { Qualification } from "./leads";

export type AssessmentView = {
  id: string;
  kind: "ai" | "override";
  totalScore: number;
  label: "hot" | "warm" | "cold";
  needsReview: boolean;
  confidence: Confidence | null;
  categories: CategoryScores | null;
  summary: string | null;
  strengths: string[];
  risks: string[];
  missingInfo: string[];
  nextAction: string | null;
  promptVersion: string | null;
  model: string | null;
  provider: string | null;
  isSimulated: boolean;
  supersedesId: string | null;
  overrideReason: string | null;
  createdBy: string | null;
  createdAt: string;
};

export type ExecutionView = {
  id: string;
  workflowKey: string;
  driver: string;
  trigger: string;
  status: string;
  isSimulated: boolean;
  error: string | null;
  startedAt: string;
  durationMs: number | null;
  events: {
    sequence: number;
    stepKey: string;
    stepType: string;
    status: string;
    durationMs: number | null;
    detail: Record<string, unknown>;
  }[];
};

export type LeadDetail = {
  id: string;
  fullName: string;
  email: string;
  jobTitle: string | null;
  phone: string | null;
  companyName: string | null;
  source: string;
  message: string | null;
  budget: string | null;
  urgency: "unknown" | "low" | "medium" | "high";
  qualification: Qualification;
  aiScore: number | null;
  scoreOverridden: boolean;
  lastAssessedAt: string | null;
  pipelineStage: string;
  crmSyncStatus: string;
  hubspotContactId: string | null;
  crmSyncedAt: string | null;
  receivedAt: string;
  lastActivityAt: string;
  archivedAt: string | null;
  company: {
    id: string;
    name: string;
    domain: string | null;
    websiteUrl: string | null;
    industry: string | null;
    sizeBand: string | null;
    location: string | null;
    description: string | null;
  } | null;
  assessments: AssessmentView[];
  research: {
    id: string;
    url: string;
    title: string | null;
    excerpt: string | null;
    retrievedAt: string;
    isSimulated: boolean;
    researchId: string | null;
  }[];
  /** The company's latest research run, if any. */
  researchRun: {
    id: string;
    status: "completed" | "failed";
    findings: ResearchFindings | null;
    skipped: SkippedPage[];
    pagesUsed: number;
    error: string | null;
    model: string | null;
    isSimulated: boolean;
    createdAt: string;
  } | null;
  notes: { id: string; body: string; author: string | null; isYou: boolean; createdAt: string }[];
  stageEvents: {
    id: string;
    fromStage: string | null;
    toStage: string;
    reason: string | null;
    /** Who moved it; null for seeded sample history. */
    actor: string | null;
    isYou: boolean;
    createdAt: string;
  }[];
  drafts: {
    id: string;
    subject: string;
    status: string;
    deliveryProvider: string | null;
    createdAt: string;
  }[];
  appointments: { id: string; title: string; startsAt: string; status: string; provider: string }[];
  executions: ExecutionView[];
  usage: {
    id: string;
    provider: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
    pricingVersion: string | null;
    latencyMs: number | null;
    success: boolean;
    errorCode: string | null;
    isSimulated: boolean;
    createdAt: string;
  }[];
  activeJob: { id: string; status: string; attempts: number; lastError: string | null } | null;
  /** An email draft being generated for this lead. */
  draftJob: { id: string } | null;
};

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

export async function getLeadDetail(ctx: Ctx, leadId: string): Promise<LeadDetail> {
  if (!recordId.safeParse(leadId).success)
    throw new AppError("not_found", "That lead doesn't exist in this workspace.");
  const db = ctx.supabase;
  const ws = ctx.workspace.id;
  const { data: lead, error } = await db
    .from("leads")
    .select(
      "*, company:companies!leads_workspace_id_company_id_fkey(id, name, domain, website_url, industry, size_band, location, description)",
    )
    .eq("workspace_id", ws)
    .eq("id", leadId)
    .maybeSingle();
  if (error) throw toAppError(error);
  if (!lead) throw new AppError("not_found", "That lead doesn't exist in this workspace.");

  const [
    assessments,
    notes,
    events,
    drafts,
    appointments,
    executions,
    usage,
    jobs,
    research,
    researchRun,
  ] = await Promise.all([
    db
      .from("lead_assessments")
      .select("*")
      .eq("workspace_id", ws)
      .eq("lead_id", leadId)
      .order("created_at", { ascending: false })
      .limit(20),
    db
      .from("lead_notes")
      .select("*")
      .eq("workspace_id", ws)
      .eq("lead_id", leadId)
      .is("archived_at", null)
      .order("created_at", { ascending: false })
      .limit(50),
    db
      .from("pipeline_events")
      .select("*")
      .eq("workspace_id", ws)
      .eq("lead_id", leadId)
      .order("created_at", { ascending: false })
      .limit(50),
    db
      .from("email_drafts")
      .select("id, subject, status, delivery_provider, created_at")
      .eq("workspace_id", ws)
      .eq("lead_id", leadId)
      .order("created_at", { ascending: false })
      .limit(20),
    db
      .from("appointments")
      .select("id, title, starts_at, status, provider")
      .eq("workspace_id", ws)
      .eq("lead_id", leadId)
      .order("starts_at", { ascending: false })
      .limit(20),
    db
      .from("workflow_executions")
      .select(
        "id, workflow_key, driver, trigger, status, is_simulated, error, started_at, duration_ms, execution_events(sequence, step_key, step_type, status, duration_ms, detail)",
      )
      .eq("workspace_id", ws)
      .eq("lead_id", leadId)
      .order("started_at", { ascending: false })
      .limit(10),
    db
      .from("ai_usage_events")
      .select(
        "id, provider, model, input_tokens, output_tokens, estimated_cost_usd, pricing_version, latency_ms, success, error_code, is_simulated, created_at",
      )
      .eq("workspace_id", ws)
      .eq("lead_id", leadId)
      .order("created_at", { ascending: false })
      .limit(20),
    db
      .from("automation_jobs")
      .select("id, type, status, attempts, last_error")
      .eq("workspace_id", ws)
      .eq("lead_id", leadId)
      .in("type", ["lead.qualify", "ai.email_draft"])
      .in("status", ["queued", "running"])
      .order("created_at", { ascending: false })
      .limit(10),
    lead.company_id
      ? db
          .from("research_sources")
          .select("id, url, title, excerpt, retrieved_at, is_simulated, research_id")
          .eq("workspace_id", ws)
          .eq("company_id", lead.company_id)
          .order("retrieved_at", { ascending: false })
          .limit(10)
      : Promise.resolve({ data: [], error: null }),
    lead.company_id
      ? db
          .from("company_research")
          .select(
            "id, status, findings, skipped, pages_used, error, model, is_simulated, created_at",
          )
          .eq("workspace_id", ws)
          .eq("company_id", lead.company_id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  for (const r of [
    assessments,
    notes,
    events,
    drafts,
    appointments,
    executions,
    usage,
    jobs,
    research,
    researchRun,
  ]) {
    if (r.error) throw toAppError(r.error);
  }

  const authorIds = [
    ...new Set(
      [
        ...(notes.data ?? []).map((n) => n.author_id),
        ...(events.data ?? []).map((e) => e.actor_id),
      ].filter((x): x is string => !!x),
    ),
  ];
  const { data: profiles } = authorIds.length
    ? await db.from("profiles").select("id, display_name").in("id", authorIds)
    : { data: [] };
  const names = new Map((profiles ?? []).map((p) => [p.id, p.display_name]));

  const qualifyJob = jobs.data?.find((j) => j.type === "lead.qualify");
  const draftJob = jobs.data?.find((j) => j.type === "ai.email_draft");

  const c = lead.company;
  return {
    id: lead.id,
    fullName: lead.full_name,
    email: lead.email,
    jobTitle: lead.job_title,
    phone: lead.phone,
    companyName: lead.company_name ?? c?.name ?? null,
    source: lead.source,
    message: lead.message,
    budget: lead.budget_text,
    urgency: lead.urgency as LeadDetail["urgency"],
    qualification: lead.qualification as Qualification,
    aiScore: lead.ai_score,
    scoreOverridden: lead.score_overridden,
    lastAssessedAt: lead.last_assessed_at,
    pipelineStage: lead.pipeline_stage,
    crmSyncStatus: lead.crm_sync_status,
    hubspotContactId: lead.hubspot_contact_id,
    crmSyncedAt: lead.crm_synced_at,
    receivedAt: lead.received_at,
    lastActivityAt: lead.last_activity_at,
    archivedAt: lead.archived_at,
    company: c
      ? {
          id: c.id,
          name: c.name,
          domain: c.domain,
          websiteUrl: c.website_url,
          industry: c.industry,
          sizeBand: c.size_band,
          location: c.location,
          description: c.description,
        }
      : null,
    assessments: (assessments.data ?? []).map((a) => ({
      id: a.id,
      kind: a.kind as "ai" | "override",
      totalScore: a.total_score,
      label: a.label as "hot" | "warm" | "cold",
      needsReview: a.needs_review,
      confidence: a.confidence as Confidence | null,
      categories: (a.category_scores as CategoryScores | null) ?? null,
      summary: a.summary,
      strengths: strings(a.strengths),
      risks: strings(a.risks),
      missingInfo: strings(a.missing_info),
      nextAction: a.next_action,
      promptVersion: a.prompt_version,
      model: a.model,
      provider: a.provider,
      isSimulated: a.is_simulated,
      supersedesId: a.supersedes_id,
      overrideReason: a.override_reason,
      createdBy: a.created_by,
      createdAt: a.created_at,
    })),
    research: (research.data ?? []).map((r) => ({
      id: r.id,
      url: r.url,
      title: r.title,
      excerpt: r.excerpt,
      retrievedAt: r.retrieved_at,
      isSimulated: r.is_simulated,
      researchId: r.research_id,
    })),
    researchRun: researchRun.data
      ? {
          id: researchRun.data.id,
          status: researchRun.data.status === "failed" ? "failed" : "completed",
          findings: parseFindings(researchRun.data.findings),
          skipped: parseSkipped(researchRun.data.skipped),
          pagesUsed: researchRun.data.pages_used,
          error: researchRun.data.error,
          model: researchRun.data.model,
          isSimulated: researchRun.data.is_simulated,
          createdAt: researchRun.data.created_at,
        }
      : null,
    notes: (notes.data ?? []).map((n) => ({
      id: n.id,
      body: n.body,
      author: n.author_id ? (names.get(n.author_id) ?? null) : null,
      isYou: n.author_id === ctx.user.id,
      createdAt: n.created_at,
    })),
    stageEvents: (events.data ?? []).map((e) => ({
      id: e.id,
      fromStage: e.from_stage,
      toStage: e.to_stage,
      reason: e.reason,
      actor: e.actor_id ? (names.get(e.actor_id) ?? "A workspace member") : null,
      isYou: e.actor_id === ctx.user.id,
      createdAt: e.created_at,
    })),
    drafts: (drafts.data ?? []).map((d) => ({
      id: d.id,
      subject: d.subject,
      status: d.status,
      deliveryProvider: d.delivery_provider,
      createdAt: d.created_at,
    })),
    appointments: (appointments.data ?? []).map((a) => ({
      id: a.id,
      title: a.title,
      startsAt: a.starts_at,
      status: a.status,
      provider: a.provider,
    })),
    executions: (executions.data ?? []).map((e) => ({
      id: e.id,
      workflowKey: e.workflow_key,
      driver: e.driver,
      trigger: e.trigger,
      status: e.status,
      isSimulated: e.is_simulated,
      error: e.error,
      startedAt: e.started_at,
      durationMs: e.duration_ms,
      events: [...(e.execution_events ?? [])]
        .sort((a, b) => a.sequence - b.sequence)
        .map((ev) => ({
          sequence: ev.sequence,
          stepKey: ev.step_key,
          stepType: ev.step_type,
          status: ev.status,
          durationMs: ev.duration_ms,
          detail: (ev.detail ?? {}) as Record<string, unknown>,
        })),
    })),
    usage: (usage.data ?? []).map((u) => ({
      id: u.id,
      provider: u.provider,
      model: u.model,
      inputTokens: u.input_tokens,
      outputTokens: u.output_tokens,
      estimatedCostUsd: Number(u.estimated_cost_usd),
      pricingVersion: u.pricing_version,
      latencyMs: u.latency_ms,
      success: u.success,
      errorCode: u.error_code,
      isSimulated: u.is_simulated,
      createdAt: u.created_at,
    })),
    activeJob: qualifyJob
      ? {
          id: qualifyJob.id,
          status: qualifyJob.status,
          attempts: qualifyJob.attempts,
          lastError: qualifyJob.last_error,
        }
      : null,
    draftJob: draftJob ? { id: draftJob.id } : null,
  };
}
