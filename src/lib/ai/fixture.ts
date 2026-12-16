import { AiError, ZERO_USAGE } from "./errors";
import { renderParts } from "./untrusted";
import type { AiProvider, StructuredRequest, StructuredResult } from "./types";

/** Rough token estimate for simulated usage rows (≈4 characters per token). */
const estimateTokens = (text: string) => Math.max(1, Math.ceil(text.length / 4));

/**
 * Simulated provider: returns the request's deterministic `simulate()` output,
 * validated against the same schema as a live answer. Never calls a network
 * service; usage is an estimate and cost is always 0.
 */
export const fixtureProvider: AiProvider = {
  name: "fixture",
  simulated: true,
  async generateStructured<T>(request: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const started = performance.now();
    const model = `fixture:${request.task}`;
    const raw = request.simulate();
    const parsed = request.schema.safeParse(raw);
    const latencyMs = Math.round(performance.now() - started);
    if (!parsed.success) {
      throw new AiError("invalid_output", "Simulated output did not match the schema.", {
        provider: "fixture",
        model,
        latencyMs,
        usage: ZERO_USAGE,
      });
    }
    return {
      data: parsed.data,
      usage: {
        inputTokens: estimateTokens(request.system + renderParts(request.input)),
        outputTokens: estimateTokens(JSON.stringify(parsed.data)),
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
      model,
      provider: "fixture",
      latencyMs,
      simulated: true,
    };
  },
};
