import "server-only";
import { serverEnv } from "@/lib/env/server";
import { logger } from "@/lib/logger";
import { createAnthropicProvider } from "./anthropic";
import { fixtureProvider } from "./fixture";
import type { AiProvider } from "./types";

export type ProviderChoice = { provider: AiProvider; reason: string };

/**
 * Picks the AI provider for a workspace. Demo workspaces always get the
 * simulated provider unless DEMO_ALLOW_LIVE_AI is set; a live provider needs
 * its API key. Anything else falls back to simulated — and says so.
 */
export function aiProviderFor(workspace: { isDemo: boolean }): ProviderChoice {
  const env = serverEnv();
  if (workspace.isDemo && !env.DEMO_ALLOW_LIVE_AI) {
    return { provider: fixtureProvider, reason: "demo" };
  }
  if (env.AI_PROVIDER === "anthropic") {
    if (env.ANTHROPIC_API_KEY) {
      return { provider: createAnthropicProvider(env.ANTHROPIC_API_KEY), reason: "configured" };
    }
    logger.warn("ai.provider.missing_key", { provider: "anthropic" });
    return { provider: fixtureProvider, reason: "missing_key" };
  }
  if (env.AI_PROVIDER === "openai") {
    logger.warn("ai.provider.not_implemented", { provider: "openai" });
    return { provider: fixtureProvider, reason: "not_implemented" };
  }
  return { provider: fixtureProvider, reason: "fixture" };
}
