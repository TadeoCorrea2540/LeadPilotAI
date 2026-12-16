import type { AiUsage } from "./types";

/**
 * Estimated prices in USD per million tokens. Estimates only: the UI labels
 * every cost "est.". Override with AI_PRICING_JSON (same shape, keyed by model).
 * Source: Anthropic list prices as of PRICING_VERSION; cache reads/writes use
 * the published multipliers (0.1× / 1.25× input) where no explicit price is listed.
 */
export const PRICING_VERSION = "anthropic-2026-11-03";

export type ModelPrice = { input: number; output: number; cacheRead: number; cacheWrite: number };

const fromInput = (input: number, output: number, cacheRead = input * 0.1): ModelPrice => ({
  input,
  output,
  cacheRead,
  cacheWrite: input * 1.25,
});

export const DEFAULT_PRICES: Readonly<Record<string, ModelPrice>> = {
  "claude-haiku-5-5": fromInput(0.1, 0.5),
  "claude-sonnet-5-5": fromInput(2, 10, 0.1),
  "claude-opus-5-5": fromInput(4, 20, 0.2),
  "claude-fable-5-2": fromInput(8, 40, 0.2),
};

export type CostEstimate = { usd: number; pricingVersion: string } | null;

function parseOverrides(json: string | undefined): Record<string, ModelPrice> {
  if (!json) return {};
  try {
    const parsed = JSON.parse(json) as Record<string, Partial<ModelPrice>>;
    const out: Record<string, ModelPrice> = {};
    for (const [model, p] of Object.entries(parsed)) {
      if (typeof p?.input === "number" && typeof p.output === "number") {
        out[model] = {
          input: p.input,
          output: p.output,
          cacheRead: p.cacheRead ?? p.input * 0.1,
          cacheWrite: p.cacheWrite ?? p.input * 1.25,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** Null when the model has no known price (shown as "—", never as $0). */
export function estimateCost(model: string, usage: AiUsage, overridesJson?: string): CostEstimate {
  const overrides = parseOverrides(overridesJson);
  const price = overrides[model] ?? DEFAULT_PRICES[model];
  if (!price) return null;
  const usd =
    (usage.inputTokens * price.input +
      usage.outputTokens * price.output +
      usage.cacheReadTokens * price.cacheRead +
      usage.cacheWriteTokens * price.cacheWrite) /
    1_000_000;
  return {
    usd: Math.round(usd * 1_000_000) / 1_000_000,
    pricingVersion: model in overrides ? "custom" : PRICING_VERSION,
  };
}
