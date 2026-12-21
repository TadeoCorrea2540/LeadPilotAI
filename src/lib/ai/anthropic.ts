import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AiError, ZERO_USAGE, type AiErrorCode } from "./errors";
import { renderParts } from "./untrusted";
import type { AiProvider, AiUsage, StructuredRequest, StructuredResult } from "./types";

/**
 * Models that support server-side refusal fallbacks. For these we opt in with
 * `fallbacks: "default"` so a safety refusal is retried by the API on a model
 * chosen for that refusal category. Haiku has no server-side fallback.
 */
export const FALLBACK_MODELS = /^claude-(opus-5(-5)?|sonnet-5-5|fable-5-[12]|mythos-5-[12])$/;
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";

export function usageOf(u: {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}): AiUsage {
  return {
    inputTokens: u.input_tokens,
    outputTokens: u.output_tokens,
    cacheReadTokens: u.cache_read_input_tokens ?? 0,
    cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
  };
}

export function codeFor(error: unknown): AiErrorCode {
  if (error instanceof Anthropic.RateLimitError) return "rate_limited";
  if (error instanceof Anthropic.APIConnectionTimeoutError) return "timeout";
  if (error instanceof Anthropic.APIConnectionError) return "network";
  if (error instanceof Anthropic.AuthenticationError) return "auth";
  if (error instanceof Anthropic.PermissionDeniedError) return "auth";
  if (error instanceof Anthropic.BadRequestError) return "bad_request";
  if (error instanceof Anthropic.UnprocessableEntityError) return "bad_request";
  if (error instanceof Anthropic.APIError) {
    const status = error.status;
    if (status === 529) return "overloaded";
    // Any other 4xx (unknown model, request too large) fails the same way every
    // time. 408 and 409 are the ones the SDK itself treats as worth retrying.
    if (status && status >= 400 && status < 500 && status !== 408 && status !== 409)
      return "bad_request";
  }
  return "provider_error";
}

export function createAnthropicProvider(apiKey: string): AiProvider {
  // The SDK retries 429/5xx/connection errors twice with backoff; the job queue
  // retries again later for errors that persist.
  const client = new Anthropic({ apiKey, maxRetries: 2, timeout: 60_000 });

  return {
    name: "anthropic",
    simulated: false,
    async generateStructured<T>(request: StructuredRequest<T>): Promise<StructuredResult<T>> {
      const started = performance.now();
      const fail = (
        code: AiErrorCode,
        message: string,
        usage: AiUsage = ZERO_USAGE,
        cause?: unknown,
      ) =>
        new AiError(
          code,
          message,
          {
            provider: "anthropic",
            model: request.model,
            latencyMs: Math.round(performance.now() - started),
            usage,
          },
          cause,
        );

      const withFallbacks = FALLBACK_MODELS.test(request.model);
      let message: Anthropic.Beta.BetaMessage;
      try {
        message = await client.beta.messages.create({
          model: request.model,
          max_tokens: request.maxTokens,
          system: request.system,
          messages: [{ role: "user", content: renderParts(request.input) }],
          output_config: {
            effort: request.effort,
            format: betaZodOutputFormat(request.schema),
          },
          ...(withFallbacks ? { betas: [FALLBACK_BETA], fallbacks: "default" as const } : {}),
        });
      } catch (error) {
        throw fail(codeFor(error), "The AI provider request failed.", ZERO_USAGE, error);
      }

      const usage = usageOf(message.usage);
      // Check why generation stopped before reading any content.
      if (message.stop_reason === "refusal") {
        throw fail("refusal", "The model declined to answer this request.", usage);
      }
      if (
        message.stop_reason === "max_tokens" ||
        message.stop_reason === "model_context_window_exceeded"
      ) {
        throw fail("max_tokens", "The model's answer was cut off before it finished.", usage);
      }
      const text = message.content
        .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
        .map((b) => b.text)
        .join("");
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch (error) {
        throw fail("invalid_output", "The model's answer was not valid JSON.", usage, error);
      }
      const parsed = request.schema.safeParse(json);
      if (!parsed.success) {
        throw fail(
          "invalid_output",
          "The model's answer did not match the expected format.",
          usage,
          parsed.error,
        );
      }
      return {
        data: parsed.data,
        usage,
        model: message.model,
        provider: "anthropic",
        latencyMs: Math.round(performance.now() - started),
        simulated: false,
      };
    },
  };
}

/**
 * Free key check: the Models API's retrieve call for the configured model
 * (no tokens are generated). Confirms the key works and can use that model.
 */
export async function checkAnthropic(
  apiKey: string,
  model: string,
  fetchImpl?: typeof fetch,
): Promise<{ ok: boolean; message: string }> {
  const client = new Anthropic({ apiKey, maxRetries: 0, timeout: 15_000, fetch: fetchImpl });
  try {
    await client.models.retrieve(model);
    return { ok: true, message: `The API key works and can use ${model}.` };
  } catch (error) {
    const code = codeFor(error);
    if (error instanceof Anthropic.NotFoundError)
      return { ok: false, message: `The API key works, but the model ${model} wasn't found.` };
    const messages: Record<string, string> = {
      auth: "The Claude API refused the API key.",
      rate_limited: "The Claude API rate limit was reached; try again later.",
      timeout: "The Claude API didn't answer in time.",
      network: "The Claude API could not be reached.",
      overloaded: "The Claude API is overloaded; try again later.",
    };
    return { ok: false, message: messages[code] ?? `The Claude API check failed (${code}).` };
  }
}
