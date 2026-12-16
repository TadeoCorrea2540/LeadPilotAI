import "server-only";
import { serverEnv } from "@/lib/env/server";
import { estimateCost } from "@/lib/ai/pricing";
import type { AiProviderName, AiTask, AiUsage } from "@/lib/ai/types";
import { logger } from "@/lib/logger";
import type { DbClient } from "@/lib/supabase/server";

export type UsageRecord = {
  workspaceId: string;
  provider: AiProviderName;
  model: string;
  task: AiTask;
  usage: AiUsage;
  latencyMs: number;
  success: boolean;
  errorCode?: string;
  simulated: boolean;
  leadId?: string | null;
  correlationId?: string | null;
  createdBy?: string | null;
};

/**
 * Records one AI call. Simulated calls cost 0 with no pricing version; live
 * calls get an estimate, or no version when the model has no known price.
 */
export async function recordAiUsage(db: DbClient, r: UsageRecord): Promise<void> {
  const cost = r.simulated ? null : estimateCost(r.model, r.usage, serverEnv().AI_PRICING_JSON);
  const { error } = await db.from("ai_usage_events").insert({
    workspace_id: r.workspaceId,
    provider: r.provider,
    model: r.model.slice(0, 80),
    request_type: r.task,
    input_tokens: r.usage.inputTokens,
    output_tokens: r.usage.outputTokens,
    cache_read_tokens: r.usage.cacheReadTokens,
    cache_write_tokens: r.usage.cacheWriteTokens,
    estimated_cost_usd: cost?.usd ?? 0,
    pricing_version: cost?.pricingVersion ?? null,
    latency_ms: r.latencyMs,
    success: r.success,
    error_code: r.errorCode ?? null,
    is_simulated: r.simulated,
    lead_id: r.leadId ?? null,
    correlation_id: r.correlationId ?? null,
    created_by: r.createdBy ?? null,
  });
  if (error) logger.error("ai_usage.insert_failed", { code: error.code, task: r.task });
}
