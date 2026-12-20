import type { z } from "zod";

/** Request types recorded in ai_usage_events.request_type. */
export type AiTask = "qualification" | "research" | "email_draft" | "agent" | "extraction";
export type AiProviderName = "anthropic" | "fixture";
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/**
 * A piece of the user turn. Trusted parts are our own instructions; untrusted
 * parts (lead-submitted text, retrieved web content) are wrapped so the model
 * treats them as data — see `wrapUntrusted`.
 */
export type PromptPart =
  | { kind: "trusted"; text: string }
  | { kind: "untrusted"; label: string; url?: string; text: string };

export type StructuredRequest<T> = {
  task: AiTask;
  /** Output contract. The provider's result is always validated against it. */
  schema: z.ZodType<T>;
  system: string;
  input: PromptPart[];
  model: string;
  maxTokens: number;
  effort: Effort;
  /** Deterministic output for the simulated provider (demo, tests, no API key). */
  simulate: () => T;
};

export type AiUsage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
};

export type StructuredResult<T> = {
  data: T;
  usage: AiUsage;
  /** Model that actually answered (a server-side fallback may differ from the request). */
  model: string;
  provider: AiProviderName;
  /** Wall-clock time of the provider call, measured here. */
  latencyMs: number;
  simulated: boolean;
};

export interface AiProvider {
  readonly name: AiProviderName;
  readonly simulated: boolean;
  generateStructured<T>(request: StructuredRequest<T>): Promise<StructuredResult<T>>;
}
