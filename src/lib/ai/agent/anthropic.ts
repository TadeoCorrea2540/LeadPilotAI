import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { AiError, ZERO_USAGE } from "../errors";
import { FALLBACK_BETA, FALLBACK_MODELS, codeFor, usageOf } from "../anthropic";
import type {
  AgentModel,
  AgentStopReason,
  AgentTurnRequest,
  AgentTurnResult,
  ContentBlock,
} from "./types";

function stopReasonOf(reason: string | null): AgentStopReason {
  switch (reason) {
    case "end_turn":
    case "stop_sequence":
      return "end_turn";
    case "tool_use":
      return "tool_use";
    case "max_tokens":
    case "model_context_window_exceeded":
      return "max_tokens";
    case "refusal":
      return "refusal";
    default:
      return "other";
  }
}

/**
 * Live agent turns on the Messages API, streamed so answer text reaches the
 * person as it is written. One call = one model turn; the app owns the tool
 * loop (services/agent) so every tool call is authorized and logged there.
 *
 * Tool inputs here are a few short fields, so eager input streaming is left
 * off and the API validates each input against its schema; the app validates
 * it again with Zod before running anything.
 */
export function createAnthropicAgentModel(apiKey: string): AgentModel {
  const client = new Anthropic({ apiKey, maxRetries: 2, timeout: 120_000 });

  return {
    name: "anthropic",
    simulated: false,
    async turn(req: AgentTurnRequest): Promise<AgentTurnResult> {
      const started = performance.now();
      const fail = (code: AiError["code"], message: string, usage = ZERO_USAGE, cause?: unknown) =>
        new AiError(
          code,
          message,
          {
            provider: "anthropic",
            model: req.model,
            latencyMs: Math.round(performance.now() - started),
            usage,
          },
          cause,
        );

      const withFallbacks = FALLBACK_MODELS.test(req.model);
      let message: Anthropic.Beta.BetaMessage;
      try {
        const stream = client.beta.messages.stream(
          {
            model: req.model,
            max_tokens: req.maxTokens,
            system: req.system,
            // Stored history is replayed exactly as the API returned it.
            messages: req.messages as unknown as Anthropic.Beta.BetaMessageParam[],
            tools: req.tools as Anthropic.Beta.BetaTool[],
            tool_choice: { type: "auto" },
            output_config: { effort: req.effort },
            // Caches the prefix up to the latest message, so each loop step and
            // follow-up question re-reads the conversation from cache.
            cache_control: { type: "ephemeral" },
            ...(withFallbacks ? { betas: [FALLBACK_BETA], fallbacks: "default" as const } : {}),
          },
          { signal: req.signal },
        );
        stream.on("text", (delta) => req.onText(delta));
        message = await stream.finalMessage();
      } catch (error) {
        throw fail(codeFor(error), "The AI provider request failed.", ZERO_USAGE, error);
      }

      return {
        content: message.content as unknown as ContentBlock[],
        stopReason: stopReasonOf(message.stop_reason),
        usage: usageOf(message.usage),
        model: message.model,
        latencyMs: Math.round(performance.now() - started),
      };
    },
  };
}
