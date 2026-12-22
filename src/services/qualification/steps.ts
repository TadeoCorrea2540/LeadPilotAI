import "server-only";
import { z } from "zod";
import { recordId } from "@/lib/validation/ids";
import { AiError } from "@/lib/ai/errors";
import { aiProviderFor } from "@/lib/ai/registry";
import type { AiProvider, StructuredResult } from "@/lib/ai/types";
import { simulateQualification } from "@/lib/ai/prompts/qualify/simulate";
import type { QualifyInput } from "@/lib/ai/prompts/qualify/input";
import {
  PROMPT_VERSION,
  SYSTEM_PROMPT,
  buildPrompt,
  qualificationOutputSchema,
  toAssessment,
  type QualificationAssessment,
  type QualificationOutput,
} from "@/lib/ai/prompts/qualify/v2";
import { serverEnv } from "@/lib/env/server";
import { logger } from "@/lib/logger";
import { emailDomain } from "@/lib/leads/normalize";
import { researchDecision } from "@/lib/research/policy";
import type { Json } from "@/types/database.types";
import { generateWithUsage } from "@/services/ai/usage";
import type { ExecutionRecorder } from "@/services/jobs/execution";
import {
  PermanentJobError,
  type Job,
  type JobDeps,
  type JobHandler,
  type JobOutcome,
} from "@/services/jobs/types";
import { queueSyncAfterQualification } from "@/services/crm/sync";
import { researchCompany } from "@/services/research/research";

/**
 * Workflow B's steps, shared by both ways of running it: the app's worker runs
 * them back to back in one call (handler.ts), and n8n can call them one at a
 * time (stepwise.ts). Each step records itself on the execution timeline.
 * Everything a step returns is plain JSON, so it can be kept between calls.
 */

type Db = Parameters<JobHandler>[0];

/** The lead facts the AI sees, plus the company id research works on. */
export type PreparedInput = QualifyInput & { companyId: string | null };
export type QualifyResult = StructuredResult<QualificationOutput>;
export type { QualificationAssessment };

/** What every step needs: the job, its workspace and the run being recorded. */
export type QualifyRun = {
  db: Db;
  job: Job;
  leadId: string;
  refresh: boolean;
  isDemo: boolean;
  provider: AiProvider;
  exec: ExecutionRecorder;
};

const payloadSchema = z.object({
  leadId: recordId,
  /** Research the company again even if recent research exists. */
  refreshResearch: z.boolean().optional(),
});

const icpSchema = z
  .object({
    industries: z.array(z.string()).catch([]),
    company_sizes: z.array(z.string()).catch([]),
    regions: z.array(z.string()).catch([]),
    notes: z.string().nullable().catch(null),
  })
  .partial();

/** Checks the job's payload and picks the AI provider for its workspace. */
export async function prepareQualification(db: Db, job: Job, deps: JobDeps) {
  const payload = payloadSchema.safeParse(job.payload);
  if (!payload.success) throw new PermanentJobError("Job payload is invalid.", false);
  const { data: workspace, error } = await db
    .from("workspaces")
    .select("is_demo")
    .eq("id", job.workspace_id)
    .single();
  if (error) throw error;
  const provider = deps.aiProvider ?? aiProviderFor({ isDemo: workspace.is_demo }).provider;
  return {
    leadId: payload.data.leadId,
    refresh: payload.data.refreshResearch ?? false,
    isDemo: workspace.is_demo,
    provider,
  };
}

/** How the run started, as shown on its timeline. */
export function qualificationTrigger(job: Job): "retry" | "webhook" | "manual" {
  if (job.attempts > 1) return "retry";
  return (job.payload as { trigger?: unknown } | null)?.trigger === "webhook"
    ? "webhook"
    : "manual";
}

/** load_lead: the lead, its company, saved research and the ideal customer. */
export function loadLeadStep(run: QualifyRun): Promise<PreparedInput> {
  const { db, leadId } = run;
  const ws = run.job.workspace_id;
  return run.exec.step("load_lead", "database", async (detail) => {
    const { data: lead, error } = await db
      .from("leads")
      .select(
        "id, job_title, company_name, email, message, budget_text, urgency, source, archived_at, company_id",
      )
      .eq("workspace_id", ws)
      .eq("id", leadId)
      .maybeSingle();
    if (error) throw error;
    if (!lead || lead.archived_at)
      throw new PermanentJobError("The lead was archived or deleted.", false);

    const [company, research, settings] = await Promise.all([
      lead.company_id
        ? loadCompany(db, ws, lead.company_id)
        : Promise.resolve({ data: null, error: null }),
      lead.company_id
        ? loadResearch(db, ws, lead.company_id)
        : Promise.resolve({ data: [], error: null }),
      db.from("workspace_settings").select("icp").eq("workspace_id", ws).maybeSingle(),
    ]);
    for (const r of [company, research, settings]) if (r.error) throw r.error;

    const icp = icpSchema.safeParse(settings.data?.icp ?? {});
    const c = company.data;
    detail.company = !!c;
    detail.researchSources = research.data?.length ?? 0;
    return {
      companyId: lead.company_id,
      lead: {
        jobTitle: lead.job_title,
        companyName: lead.company_name,
        emailDomain: emailDomain(lead.email),
        message: lead.message,
        budget: lead.budget_text,
        urgency: lead.urgency as QualifyInput["lead"]["urgency"],
        source: lead.source,
      },
      company: c ? toCompanyInput(c) : null,
      research: toResearchInput(research.data ?? []),
      icp: icp.success
        ? {
            industries: icp.data.industries ?? [],
            companySizes: icp.data.company_sizes ?? [],
            regions: icp.data.regions ?? [],
            notes: icp.data.notes ?? null,
          }
        : null,
    } satisfies PreparedInput;
  });
}

/**
 * company_research: researches the company when needed and returns the input
 * with the fresh sources, and how the step went. A research failure is recorded, never thrown:
 * qualification goes on with whatever is already known.
 */
export async function researchStep(
  run: QualifyRun,
  input: PreparedInput,
): Promise<{ input: PreparedInput; status: StepOutcome["status"] }> {
  const next = structuredClone(input);
  const research = await researchForQualification(run, next);
  await run.exec.record(
    "company_research",
    "integration",
    research.status,
    research.startedAt,
    research.durationMs,
    research.detail,
  );
  return { input: next, status: research.status };
}

/** ai_qualification: category scores with evidence, validated against the schema. */
export function aiQualificationStep(run: QualifyRun, input: PreparedInput): Promise<QualifyResult> {
  const { db, job, provider } = run;
  const model = provider.simulated ? `fixture:qualification` : serverEnv().AI_MODEL_QUALIFY;
  return run.exec.step("ai_qualification", "ai", async (detail) => {
    detail.provider = provider.name;
    detail.promptVersion = PROMPT_VERSION;
    detail.simulated = provider.simulated;
    const r = await generateWithUsage(
      db,
      provider,
      {
        task: "qualification",
        schema: qualificationOutputSchema,
        system: SYSTEM_PROMPT,
        input: buildPrompt(input),
        model,
        maxTokens: 8000,
        effort: "medium",
        simulate: () => simulateQualification(input),
      },
      {
        workspaceId: job.workspace_id,
        leadId: run.leadId,
        correlationId: job.correlation_id,
        createdBy: job.created_by,
      },
    ).catch((error: unknown) => {
      if (error instanceof AiError) detail.errorCode = error.code;
      throw error;
    });
    detail.model = r.model;
    detail.latencyMs = r.latencyMs;
    return r;
  });
}

/** compute_score: the app, not the model, turns category scores into the total. */
export function computeScoreStep(
  run: QualifyRun,
  result: QualifyResult,
  input: PreparedInput,
): Promise<QualificationAssessment> {
  return run.exec.step("compute_score", "decision", (detail) => {
    const a = toAssessment(result.data, input);
    detail.total = a.total;
    detail.label = a.label;
    detail.needsReview = a.needsReview;
    if (a.strippedEvidence) detail.strippedEvidence = a.strippedEvidence;
    return a;
  });
}

/** save_assessment: stores the assessment and updates the lead (one RPC). */
export function saveAssessmentStep(
  run: QualifyRun,
  assessment: QualificationAssessment,
  result: QualifyResult,
): Promise<void> {
  return run.exec.step("save_assessment", "database", async () => {
    const categories = Object.fromEntries(
      Object.entries(assessment.categories).map(([k, c]) => [
        k,
        { score: c.score, max: c.max, evidence: c.evidence, unknowns: c.unknowns },
      ]),
    );
    const { error } = await run.db.rpc("record_assessment", {
      p_lead_id: run.leadId,
      p_category_scores: categories as Json,
      p_total_score: assessment.total,
      p_needs_review: assessment.needsReview,
      p_confidence: assessment.confidence,
      p_summary: assessment.summary,
      p_strengths: assessment.strengths,
      p_risks: assessment.risks,
      p_missing_info: assessment.missingInfo,
      p_next_action: assessment.nextAction,
      p_prompt_version: PROMPT_VERSION,
      p_model: result.model,
      p_provider: result.provider,
      p_is_simulated: result.simulated,
      p_actor_id: run.job.created_by ?? undefined,
    });
    if (error) throw error;
  });
}

/** Whether a saved assessment sends the lead on to the CRM (workflow C). */
export const goesToCrm = (a: Pick<QualificationAssessment, "needsReview" | "label">) =>
  !a.needsReview && (a.label === "hot" || a.label === "warm");

/**
 * After saving: Hot and Warm leads go to the CRM (simulated unless HubSpot is
 * configured); leads that need review wait for a person. Returns the job ids
 * the worker should start right away.
 */
export async function queueFollowUps(
  run: QualifyRun,
  assessment: QualificationAssessment,
): Promise<string[]> {
  if (!goesToCrm(assessment)) return [];
  const syncJobId = await queueSyncAfterQualification(run.db, {
    leadId: run.leadId,
    qualificationJobId: run.job.id,
    actorId: run.job.created_by,
  });
  return syncJobId ? [syncJobId] : [];
}

/** The job's result once the assessment is saved. */
export const qualificationOutcome = (
  assessment: QualificationAssessment,
  followUpJobIds: string[],
): JobOutcome => ({
  status: "succeeded",
  summary: `Score ${assessment.total} (${assessment.label})`,
  followUpJobIds,
});

/**
 * How a failed run is reported: the message shown on the timeline, and the
 * error the job fails with (an AI failure retrying can't fix is permanent).
 */
export function qualificationFailure(error: unknown): { message: string; error: unknown } {
  const message =
    error instanceof AiError || error instanceof PermanentJobError
      ? error.message
      : "Qualification failed unexpectedly.";
  return {
    message,
    error: error instanceof AiError && !error.transient ? new PermanentJobError(message) : error,
  };
}

const loadCompany = (db: Db, ws: string, companyId: string) =>
  db
    .from("companies")
    .select("name, domain, industry, size_band, location, description")
    .eq("workspace_id", ws)
    .eq("id", companyId)
    .maybeSingle();

const loadResearch = (db: Db, ws: string, companyId: string) =>
  db
    .from("research_sources")
    .select("id, url, title, excerpt, is_simulated")
    .eq("workspace_id", ws)
    .eq("company_id", companyId)
    .order("retrieved_at", { ascending: false })
    .limit(5);

type CompanyRow = NonNullable<Awaited<ReturnType<typeof loadCompany>>["data"]>;
type ResearchRow = NonNullable<Awaited<ReturnType<typeof loadResearch>>["data"]>[number];

const toCompanyInput = (c: CompanyRow): NonNullable<QualifyInput["company"]> => ({
  name: c.name,
  domain: c.domain,
  industry: c.industry,
  sizeBand: c.size_band,
  location: c.location,
  description: c.description,
});

const toResearchInput = (rows: ResearchRow[]): QualifyInput["research"] =>
  rows.map((r) => ({
    id: r.id,
    url: r.url,
    title: r.title,
    excerpt: r.excerpt,
    simulated: r.is_simulated,
  }));

type StepOutcome = {
  status: "succeeded" | "failed" | "skipped";
  startedAt: Date;
  durationMs: number;
  detail: Record<string, unknown>;
};

/**
 * Runs (or decides to skip) the `company_research` step and says how to record
 * it. Research runs when the company has a domain and its research is missing,
 * older than 30 days, or a refresh was asked for. It never throws for a
 * research failure. On success, `input` is updated in place with the fresh
 * sources and company fields.
 */
async function researchForQualification(
  run: QualifyRun,
  input: PreparedInput,
): Promise<StepOutcome> {
  const { db } = run;
  const ws = run.job.workspace_id;
  const startedAt = new Date();
  const t0 = performance.now();
  const detail: Record<string, unknown> = {};
  const result = (status: StepOutcome["status"]): StepOutcome => ({
    status,
    startedAt,
    durationMs: performance.now() - t0,
    detail,
  });

  if (!input.companyId || !input.company) {
    detail.reason = "The lead has no company";
    return result("skipped");
  }
  const { data: latest, error } = await db
    .from("company_research")
    .select("status, created_at")
    .eq("workspace_id", ws)
    .eq("company_id", input.companyId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  const decision = researchDecision(
    input.company,
    latest
      ? { status: latest.status as "completed" | "failed", createdAt: latest.created_at }
      : null,
    { refresh: run.refresh },
  );
  if (!decision.run) {
    if (input.research.length === 0) {
      detail.reason = decision.reason;
      return result("skipped");
    }
    detail.reused = decision.reason;
    detail.sources = input.research.length;
    detail.simulated = input.research.some((r) => r.simulated);
    return result("succeeded");
  }

  const companyId = input.companyId;
  let outcome: Awaited<ReturnType<typeof researchCompany>>;
  try {
    outcome = await researchCompany(db, {
      workspaceId: ws,
      companyId,
      isDemo: run.isDemo,
      provider: run.provider,
      actorId: run.job.created_by,
      leadId: run.leadId,
      correlationId: run.job.correlation_id,
    });
  } catch (error) {
    // Unexpected (database) errors: record them, and score with what is known.
    logger.error("research.failed_unexpectedly", { workspaceId: ws, companyId });
    detail.error = error instanceof Error ? error.message.slice(0, 300) : "Research failed";
    return result("failed");
  }

  if (outcome.status === "skipped") {
    detail.reason = outcome.reason;
    if (input.research.length) detail.sources = input.research.length;
    return result("skipped");
  }
  detail.skippedPages = outcome.skipped.length;
  if (outcome.status === "failed") {
    detail.error = outcome.reason;
    return result("failed");
  }
  detail.pages = outcome.pages;
  detail.simulated = outcome.simulated;
  detail.model = outcome.model;
  if (outcome.findings.flaggedSources.length)
    detail.flaggedSources = outcome.findings.flaggedSources.length;
  if (outcome.droppedItems) detail.droppedItems = outcome.droppedItems;

  // Qualification sees the fresh sources and any company fields research filled in.
  const [company, research] = await Promise.all([
    loadCompany(db, ws, companyId),
    loadResearch(db, ws, companyId),
  ]);
  if (company.error) throw company.error;
  if (research.error) throw research.error;
  if (company.data) input.company = toCompanyInput(company.data);
  input.research = toResearchInput(research.data ?? []);
  return result("succeeded");
}
