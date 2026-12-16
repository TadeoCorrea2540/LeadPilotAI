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
import { emailDomain } from "@/lib/leads/normalize";
import type { Json } from "@/types/database.types";
import { recordAiUsage } from "@/services/ai/usage";
import { ExecutionRecorder } from "@/services/jobs/execution";
import { PermanentJobError, type JobHandler } from "@/services/jobs/types";

const payloadSchema = z.object({ leadId: recordId });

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
    trigger: job.attempts > 1 ? "retry" : "manual",
    jobId: job.id,
    leadId,
    correlationId: job.correlation_id,
    isSimulated: provider.simulated,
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
          ? db
              .from("companies")
              .select("name, domain, industry, size_band, location, description")
              .eq("workspace_id", ws)
              .eq("id", lead.company_id)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        lead.company_id
          ? db
              .from("research_sources")
              .select("id, url, title, excerpt, is_simulated")
              .eq("workspace_id", ws)
              .eq("company_id", lead.company_id)
              .order("retrieved_at", { ascending: false })
              .limit(5)
          : Promise.resolve({ data: [], error: null }),
        db.from("workspace_settings").select("icp").eq("workspace_id", ws).maybeSingle(),
      ]);
      for (const r of [company, research, settings]) if (r.error) throw r.error;

      const icp = icpSchema.safeParse(settings.data?.icp ?? {});
      const c = company.data;
      detail.company = !!c;
      detail.researchSources = research.data?.length ?? 0;
      return {
        lead: {
          jobTitle: lead.job_title,
          companyName: lead.company_name,
          emailDomain: emailDomain(lead.email),
          message: lead.message,
          budget: lead.budget_text,
          urgency: lead.urgency as QualifyInput["lead"]["urgency"],
          source: lead.source,
        },
        company: c
          ? {
              name: c.name,
              domain: c.domain,
              industry: c.industry,
              sizeBand: c.size_band,
              location: c.location,
              description: c.description,
            }
          : null,
        research: (research.data ?? []).map((r) => ({
          id: r.id,
          url: r.url,
          title: r.title,
          excerpt: r.excerpt,
          simulated: r.is_simulated,
        })),
        icp: icp.success
          ? {
              industries: icp.data.industries ?? [],
              companySizes: icp.data.company_sizes ?? [],
              regions: icp.data.regions ?? [],
              notes: icp.data.notes ?? null,
            }
          : null,
      } satisfies QualifyInput;
    });

    if (input.research.length === 0) {
      await exec.skip("company_research", "integration", "No stored research for this company yet");
    } else {
      await exec.step("company_research", "integration", (detail) => {
        detail.sources = input.research.length;
        detail.simulated = input.research.some((r) => r.simulated);
      });
    }

    const model = provider.simulated ? `fixture:qualification` : serverEnv().AI_MODEL_QUALIFY;
    const result = await exec.step("ai_qualification", "ai", async (detail) => {
      detail.provider = provider.name;
      detail.promptVersion = PROMPT_VERSION;
      detail.simulated = provider.simulated;
      try {
        const r = await provider.generateStructured({
          task: "qualification",
          schema: qualificationOutputSchema,
          system: SYSTEM_PROMPT,
          input: buildPrompt(input),
          model,
          maxTokens: 8000,
          effort: "medium",
          simulate: () => simulateQualification(input),
        });
        detail.model = r.model;
        detail.latencyMs = r.latencyMs;
        await recordAiUsage(db, {
          workspaceId: ws,
          provider: r.provider,
          model: r.model,
          task: "qualification",
          usage: r.usage,
          latencyMs: r.latencyMs,
          success: true,
          simulated: r.simulated,
          leadId,
          correlationId: job.correlation_id,
          createdBy: job.created_by,
        });
        return r;
      } catch (error) {
        if (error instanceof AiError) {
          detail.errorCode = error.code;
          await recordAiUsage(db, {
            workspaceId: ws,
            provider: error.details.provider,
            model: error.details.model,
            task: "qualification",
            usage: error.details.usage ?? {
              inputTokens: 0,
              outputTokens: 0,
              cacheReadTokens: 0,
              cacheWriteTokens: 0,
            },
            latencyMs: error.details.latencyMs,
            success: false,
            errorCode: error.code,
            simulated: provider.simulated,
            leadId,
            correlationId: job.correlation_id,
            createdBy: job.created_by,
          });
        }
        throw error;
      }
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

    const status = assessment.needsReview ? "needs_review" : "succeeded";
    await exec.finish(status);
    return { status, summary: `Score ${assessment.total} (${assessment.label})` };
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
