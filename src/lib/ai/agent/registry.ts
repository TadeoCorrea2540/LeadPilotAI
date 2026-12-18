import "server-only";
import { serverEnv } from "@/lib/env/server";
import { createAnthropicAgentModel } from "./anthropic";
import { createSimulatedAgent } from "./simulated";
import type { AgentModel } from "./types";

export type AgentChoice = {
  model: AgentModel;
  /** Model id sent to the provider ("fixture:agent" when simulated). */
  modelId: string;
  /** Why this provider: configured, demo, fixture, missing_key, not_implemented. */
  reason: string;
};

/**
 * Same rules as `aiProviderFor`: demo workspaces always get the simulated
 * agent unless DEMO_ALLOW_LIVE_AI is set, and a live agent needs its API key.
 */
export function agentModelFor(workspace: { isDemo: boolean }): AgentChoice {
  const env = serverEnv();
  const simulated = (reason: string): AgentChoice => ({
    model: createSimulatedAgent({ chunkDelayMs: 12 }),
    modelId: "fixture:agent",
    reason,
  });
  if (workspace.isDemo && !env.DEMO_ALLOW_LIVE_AI) return simulated("demo");
  if (env.AI_PROVIDER === "anthropic") {
    if (!env.ANTHROPIC_API_KEY) return simulated("missing_key");
    return {
      model: createAnthropicAgentModel(env.ANTHROPIC_API_KEY),
      modelId: env.AI_MODEL_AGENT,
      reason: "configured",
    };
  }
  if (env.AI_PROVIDER === "openai") return simulated("not_implemented");
  return simulated("fixture");
}
