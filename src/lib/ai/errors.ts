import type { AiProviderName, AiUsage } from "./types";

export type AiErrorCode =
  | "refusal"
  | "max_tokens"
  | "invalid_output"
  | "rate_limited"
  | "overloaded"
  | "timeout"
  | "network"
  | "auth"
  | "bad_request"
  | "provider_error";

/** Codes worth retrying later; everything else fails the job permanently. */
const TRANSIENT: ReadonlySet<AiErrorCode> = new Set([
  "rate_limited",
  "overloaded",
  "timeout",
  "network",
  "provider_error",
]);

export class AiError extends Error {
  readonly transient: boolean;
  constructor(
    readonly code: AiErrorCode,
    message: string,
    readonly details: {
      provider: AiProviderName;
      model: string;
      latencyMs: number;
      /** Tokens billed before the failure (e.g. an answer that failed validation). */
      usage?: AiUsage;
    },
    override readonly cause?: unknown,
  ) {
    super(message);
    this.name = "AiError";
    this.transient = TRANSIENT.has(code);
  }
}

export const ZERO_USAGE: AiUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};
