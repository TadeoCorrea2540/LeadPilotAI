import type { AiProviderName, AiUsage, Effort } from "../types";
import type { ToolSpec } from "./tools";

/**
 * Content blocks in Messages API shape. Assistant turns are stored and replayed
 * exactly as the provider returned them (thinking blocks included), so blocks
 * we do not inspect pass through as `OtherBlock`.
 */
export type TextBlock = { type: "text"; text: string };
export type ToolUseBlock = { type: "tool_use"; id: string; name: string; input: unknown };
export type ToolResultBlock = {
  type: "tool_result";
  tool_use_id: string;
  content: string;
  is_error?: boolean;
};
export type OtherBlock = { type: string; [key: string]: unknown };
export type ContentBlock = TextBlock | ToolUseBlock | ToolResultBlock | OtherBlock;

export type AgentMessage = { role: "user" | "assistant"; content: ContentBlock[] };

export type AgentStopReason = "end_turn" | "tool_use" | "max_tokens" | "refusal" | "other";

export type AgentTurnRequest = {
  model: string;
  system: string;
  messages: AgentMessage[];
  tools: ToolSpec[];
  maxTokens: number;
  effort: Effort;
  /** Called with each piece of visible answer text as it is generated. */
  onText: (delta: string) => void;
  signal?: AbortSignal;
};

export type AgentTurnResult = {
  content: ContentBlock[];
  stopReason: AgentStopReason;
  usage: AiUsage;
  /** Model that answered (a server-side fallback may differ from the request). */
  model: string;
  latencyMs: number;
};

export interface AgentModel {
  readonly name: AiProviderName;
  readonly simulated: boolean;
  turn(request: AgentTurnRequest): Promise<AgentTurnResult>;
}

export const isText = (b: ContentBlock): b is TextBlock =>
  b.type === "text" && typeof (b as TextBlock).text === "string";
export const isToolUse = (b: ContentBlock): b is ToolUseBlock =>
  b.type === "tool_use" && typeof (b as ToolUseBlock).id === "string";
export const isToolResult = (b: ContentBlock): b is ToolResultBlock =>
  b.type === "tool_result" && typeof (b as ToolResultBlock).tool_use_id === "string";
