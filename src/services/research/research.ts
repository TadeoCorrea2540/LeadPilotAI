import "server-only";
import { AiError } from "@/lib/ai/errors";
import {
  PROMPT_VERSION,
  SYSTEM_PROMPT,
  buildPrompt,
  researchOutputSchema,
  simulateResearch,
  toFindings,
} from "@/lib/ai/prompts/research/v1";
import type { AiProvider } from "@/lib/ai/types";
import { serverEnv } from "@/lib/env/server";
import { logger } from "@/lib/logger";
import { gatherPages, type PageFetcher } from "@/lib/research/gather";
import { LIVE_RESEARCH_PER_HOUR } from "@/lib/research/policy";
import { safeFetch } from "@/lib/research/safe-fetch";
import { SIMULATED_TLD, simulatedFetcher } from "@/lib/research/simulated";
import type { ResearchFindings, SkippedPage } from "@/lib/research/types";
import { hitRateLimit } from "@/lib/security/rate-limit";
import type { DbClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database.types";
import { generateWithUsage } from "@/services/ai/usage";

export type ResearchSource = "simulated" | "web";

export type ResearchOutcome =
  | { status: "skipped"; reason: string }
  | { status: "failed"; reason: string; researchId: string | null; skipped: SkippedPage[] }
  | {
      status: "completed";
      researchId: string;
      pages: number;
      skipped: SkippedPage[];
      findings: ResearchFindings;
      droppedItems: number;
      simulated: boolean;
      model: string;
    };

type Args = {
  workspaceId: string;
  companyId: string;
  isDemo: boolean;
  provider: AiProvider;
  actorId: string | null;
  leadId?: string | null;
  correlationId?: string | null;
  /** Overrides the page source (tests). */
  fetcher?: { fetch: PageFetcher; simulated: boolean };
};

/**
 * Where pages come from. Demo workspaces and RESEARCH_PROVIDER=fixture read
 * synthetic sites, which exist only for fictional `.example` domains; live
 * fetching is an explicit opt-in (RESEARCH_PROVIDER=fetch) and rate-limited.
 */
async function pageSource(
  args: Args,
  company: {
    name: string;
    domain: string;
    industry: string | null;
    location: string | null;
    description: string | null;
  },
): Promise<{ fetch: PageFetcher; simulated: boolean } | { skip: string }> {
  if (args.fetcher) return args.fetcher;
  const mode = args.isDemo ? "fixture" : serverEnv().RESEARCH_PROVIDER;
  if (mode === "none") return { skip: "Company research is turned off (RESEARCH_PROVIDER=none)" };
  if (mode === "fixture") {
    if (!company.domain.endsWith(SIMULATED_TLD)) {
      return {
        skip: "Simulated research only covers fictional .example sites; live research is off",
      };
    }
    return { fetch: simulatedFetcher(company), simulated: true };
  }
  const allowed = await hitRateLimit(`research:${args.workspaceId}`, 3600, LIVE_RESEARCH_PER_HOUR);
  if (!allowed) return { skip: "Hourly limit for live research reached" };
  return { fetch: safeFetch, simulated: false };
}

async function record(
  db: DbClient,
  args: Args,
  run: {
    status: "completed" | "failed";
    findings?: ResearchFindings;
    skipped: SkippedPage[];
    sources?: {
      url: string;
      title: string | null;
      excerpt: string;
      content_hash: string;
      retrieved_at: string;
      /** Whether the page came from a synthetic demo site (the run may also be simulated by its AI). */
      is_simulated: boolean;
    }[];
    model?: string | null;
    provider?: string | null;
    simulated: boolean;
    error?: string;
  },
): Promise<string> {
  const { data, error } = await db.rpc("record_company_research", {
    p_workspace_id: args.workspaceId,
    p_company_id: args.companyId,
    p_status: run.status,
    p_findings: (run.findings ?? null) as Json,
    p_skipped: run.skipped as Json,
    p_sources: (run.sources ?? []) as Json,
    p_prompt_version: PROMPT_VERSION,
    // Empty when no AI call was made (stored as null).
    p_model: run.model ?? "",
    p_provider: run.provider ?? "",
    p_is_simulated: run.simulated,
    p_error: run.error,
    p_actor_id: args.actorId ?? undefined,
  });
  if (error) throw error;
  return data;
}

/**
 * Researches one company: reads a few public pages (robots.txt honored,
 * SSRF-guarded), has the AI summarize them with citations, and stores the run
 * and its sources. Page text is untrusted data throughout. Returns an outcome
 * instead of throwing for anything a person should see as "research failed".
 */
export async function researchCompany(db: DbClient, args: Args): Promise<ResearchOutcome> {
  const { data: company, error } = await db
    .from("companies")
    .select("name, domain, industry, location, description")
    .eq("workspace_id", args.workspaceId)
    .eq("id", args.companyId)
    .maybeSingle();
  if (error) throw error;
  if (!company?.domain) return { status: "skipped", reason: "The company has no website domain" };
  const target = { ...company, domain: company.domain };

  const source = await pageSource(args, target);
  if ("skip" in source) return { status: "skipped", reason: source.skip };

  const { pages, skipped } = await gatherPages(target.domain, source.fetch);
  if (pages.length === 0) {
    const reason = "No page of the company's site could be read";
    const researchId = await record(db, args, {
      status: "failed",
      skipped,
      simulated: source.simulated,
      error: reason,
    });
    return { status: "failed", reason, researchId, skipped };
  }

  const model = args.provider.simulated ? "fixture:research" : serverEnv().AI_MODEL_RESEARCH;
  let result;
  try {
    result = await generateWithUsage(
      db,
      args.provider,
      {
        task: "research",
        schema: researchOutputSchema,
        system: SYSTEM_PROMPT,
        input: buildPrompt({ name: target.name, domain: target.domain }, pages),
        model,
        maxTokens: 4000,
        effort: "low",
        simulate: () => simulateResearch(pages),
      },
      {
        workspaceId: args.workspaceId,
        leadId: args.leadId ?? null,
        correlationId: args.correlationId ?? null,
        createdBy: args.actorId,
      },
    );
  } catch (e) {
    if (!(e instanceof AiError)) throw e;
    logger.warn("research.ai_failed", { code: e.code, workspaceId: args.workspaceId });
    const reason = `The AI summary failed: ${e.message}`;
    const researchId = await record(db, args, {
      status: "failed",
      skipped,
      model: e.details.model,
      provider: e.details.provider,
      simulated: source.simulated || args.provider.simulated,
      error: reason,
    });
    return { status: "failed", reason, researchId, skipped };
  }

  const { findings, dropped } = toFindings(result.data, pages);
  const simulated = source.simulated || result.simulated;
  const researchId = await record(db, args, {
    status: "completed",
    findings,
    skipped,
    sources: pages.map((p) => ({
      url: p.url,
      title: p.title,
      excerpt: (p.description ? `${p.description}\n${p.text}` : p.text).slice(0, 4000),
      content_hash: p.contentHash,
      retrieved_at: p.retrievedAt,
      is_simulated: source.simulated,
    })),
    model: result.model,
    provider: result.provider,
    simulated,
  });
  return {
    status: "completed",
    researchId,
    pages: pages.length,
    skipped,
    findings,
    droppedItems: dropped,
    simulated,
    model: result.model,
  };
}
