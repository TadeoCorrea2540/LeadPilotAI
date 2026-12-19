import "server-only";
import { z } from "zod";
import { recordId } from "@/lib/validation/ids";
import { AiError } from "@/lib/ai/errors";
import { aiProviderFor } from "@/lib/ai/registry";
import { simulateQualification } from "@/lib/ai/prompts/qualify/simulate";
import type { QualifyInput } from "@/lib/ai/prompts/qualify/input";
import {
  PROMPT_VERSION,
  SYSTEM_PROMPT,
  buildPrompt,
  qualificationOutputSchema,
  toAssessment,
} from "@/lib/ai/prompts/qualify/v1";
import { serverEnv } from "@/lib/env/server";
import { logger } from "@/lib/logger";
import { emailDomain } from "@/lib/leads/normalize";
import { researchDecision } from "@/lib/research/policy";
import type { Json } from "@/types/database.types";
import { generateWithUsage } from "@/services/ai/usage";
import { ExecutionRecorder } from "@/services/jobs/execution";
import { orchestrationOf, PermanentJobError, type JobHandler } from "@/services/jobs/types";
import { queueSyncAfterQualification } from "@/services/crm/sync";
import { researchCompany } from "@/services/research/research";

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

/**
 * Qualifies one lead: load facts → AI category scores → score in code →
 * record_assessment. Runs with the service role on behalf of job.created_by;
 * every query is pinned to job.workspace_id.
 */
export const qualifyLeadHandler: JobHandler = async (db, job, deps) => {
  const payload = payloadSchema.safeParse(job.payload);
  if (!payload.success) throw new PermanentJobError("Job payload is invalid.", false);
  const leadId = payload.data.leadId;
  const ws = job.workspace_id;

  const { data: workspace, error: wsError } = await db
    .from("workspaces")
    .select("is_demo")
    .eq("id", ws)
    .single();
  if (wsError) throw wsError;
  const choice = deps.aiProvider
    ? { provider: deps.aiProvider, reason: "injected" }
    : aiProviderFor({ isDemo: workspace.is_demo });
  const provider = choice.provider;

  const exec = await ExecutionRecorder.start(db, {
    workspaceId: ws,
    workflowKey: "research_qualification",
    trigger:
      job.attempts > 1
        ? "retry"
        : (job.payload as { trigger?: unknown } | null)?.trigger === "webhook"
          ? "webhook"
          : "manual",
    jobId: job.id,
    leadId,
    correlationId: job.correlation_id,
    isSimulated: provider.simulated,
    ...orchestrationOf(deps),
  });

  try {
    const input = await exec.step("load_lead", "database", async (detail) => {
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
      } satisfies QualifyInput & { companyId: string | null };
    });

    const research = await researchForQualification(db, {
      ws,
      input,
      isDemo: workspace.is_demo,
      provider,
      refresh: payload.data.refreshResearch ?? false,
      actorId: job.created_by,
      leadId,
      correlationId: job.correlation_id,
    });
    await exec.record(
      "company_research",
      "integration",
      research.status,
      research.startedAt,
      research.durationMs,
      research.detail,
    );

    const model = provider.simulated ? `fixture:qualification` : serverEnv().AI_MODEL_QUALIFY;
    const result = await exec.step("ai_qualification", "ai", async (detail) => {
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
        { workspaceId: ws, leadId, correlationId: job.correlation_id, createdBy: job.created_by },
      ).catch((error: unknown) => {
        if (error instanceof AiError) detail.errorCode = error.code;
        throw error;
      });
      detail.model = r.model;
      detail.latencyMs = r.latencyMs;
      return r;
    });

    const assessment = await exec.step("compute_score", "decision", (detail) => {
      const a = toAssessment(result.data, input);
      detail.total = a.total;
      detail.label = a.label;
      detail.needsReview = a.needsReview;
      if (a.strippedEvidence) detail.strippedEvidence = a.strippedEvidence;
      return a;
    });

    await exec.step("save_assessment", "database", async () => {
      const categories = Object.fromEntries(
        Object.entries(assessment.categories).map(([k, c]) => [
          k,
          { score: c.score, max: c.max, evidence: c.evidence, unknowns: c.unknowns },
        ]),
      );
      const { error } = await db.rpc("record_assessment", {
        p_lead_id: leadId,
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
        p_actor_id: job.created_by ?? undefined,
      });
      if (error) throw error;
    });

    // "Needs review" is a property of the lead and its execution; the job itself succeeded.
    await exec.finish(assessment.needsReview ? "needs_review" : "succeeded");

    // Workflow C: Hot and Warm leads go to the CRM (simulated unless HubSpot is
    // configured). Leads that need review wait for a person.
    const followUpJobIds: string[] = [];
    if (!assessment.needsReview && (assessment.label === "hot" || assessment.label === "warm")) {
      const syncJobId = await queueSyncAfterQualification(db, {
        leadId,
        qualificationJobId: job.id,
        actorId: job.created_by,
      });
      if (syncJobId) followUpJobIds.push(syncJobId);
    }
    return {
      status: "succeeded",
      summary: `Score ${assessment.total} (${assessment.label})`,
      followUpJobIds,
    };
  } catch (error) {
    const message =
      error instanceof AiError || error instanceof PermanentJobError
        ? error.message
        : "Qualification failed unexpectedly.";
    await exec.finish("failed", message);
    if (error instanceof AiError && !error.transient) {
      throw new PermanentJobError(message);
    }
    throw error;
  }
};

type Db = Parameters<JobHandler>[0];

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
 * research failure: qualification goes on with whatever is already known.
 * On success, `input` is updated with the fresh sources and company fields.
 */
async function researchForQualification(
  db: Db,
  a: {
    ws: string;
    input: QualifyInput & { companyId: string | null };
    isDemo: boolean;
    provider: Parameters<typeof researchCompany>[1]["provider"];
    refresh: boolean;
    actorId: string | null;
    leadId: string;
    correlationId: string | null;
  },
): Promise<StepOutcome> {
  const startedAt = new Date();
  const t0 = performance.now();
  const detail: Record<string, unknown> = {};
  const result = (status: StepOutcome["status"]): StepOutcome => ({
    status,
    startedAt,
    durationMs: performance.now() - t0,
    detail,
  });
  const { input } = a;

  if (!input.companyId || !input.company) {
    detail.reason = "The lead has no company";
    return result("skipped");
  }
  const { data: latest, error } = await db
    .from("company_research")
    .select("status, created_at")
    .eq("workspace_id", a.ws)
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
    { refresh: a.refresh },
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
      workspaceId: a.ws,
      companyId,
      isDemo: a.isDemo,
      provider: a.provider,
      actorId: a.actorId,
      leadId: a.leadId,
      correlationId: a.correlationId,
    });
  } catch (error) {
    // Unexpected (database) errors: record them, and score with what is known.
    logger.error("research.failed_unexpectedly", { workspaceId: a.ws, companyId });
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
    loadCompany(db, a.ws, companyId),
    loadResearch(db, a.ws, companyId),
  ]);
  if (company.error) throw company.error;
  if (research.error) throw research.error;
  if (company.data) input.company = toCompanyInput(company.data);
  input.research = toResearchInput(research.data ?? []);
  return result("succeeded");
}
