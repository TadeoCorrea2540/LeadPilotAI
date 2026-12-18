import { wrapUntrusted } from "../untrusted";
import {
  isToolResult,
  isToolUse,
  type AgentMessage,
  type ContentBlock,
  type ToolResultBlock,
} from "./types";

export const INTERRUPTED_RESULT = "This tool call was interrupted before it ran. Nothing was done.";

/**
 * Turns stored conversation rows into a valid Messages API history:
 * - drops anything before the first user message;
 * - merges consecutive messages of the same role (a turn that stopped after
 *   tool results is followed by the next question in the same user message);
 * - answers any tool call that has no result (an interrupted turn) with an
 *   error result, so the history never has a dangling tool_use;
 * - drops tool results that answer no tool call in the previous assistant turn.
 * Tool results always come first in their user message, as the API requires.
 */
export function prepareHistory(stored: AgentMessage[]): AgentMessage[] {
  const first = stored.findIndex((m) => m.role === "user");
  if (first < 0) return [];

  const merged: AgentMessage[] = [];
  for (const m of stored.slice(first)) {
    const last = merged.at(-1);
    if (last && last.role === m.role) last.content = [...last.content, ...m.content];
    else merged.push({ role: m.role, content: [...m.content] });
  }

  const out: AgentMessage[] = [];
  for (let i = 0; i < merged.length; i++) {
    const m = merged[i]!;
    if (m.role === "assistant") {
      out.push(m);
      continue;
    }
    const prev = out.at(-1);
    const calls = prev?.role === "assistant" ? prev.content.filter(isToolUse) : [];
    const results = m.content.filter(isToolResult);
    const answered = new Set(results.map((r) => r.tool_use_id));
    const callIds = new Set(calls.map((c) => c.id));
    const kept: ToolResultBlock[] = results.filter((r) => callIds.has(r.tool_use_id));
    const missing: ToolResultBlock[] = calls
      .filter((c) => !answered.has(c.id))
      .map((c) => ({
        type: "tool_result",
        tool_use_id: c.id,
        content: INTERRUPTED_RESULT,
        is_error: true,
      }));
    const rest = m.content.filter((b) => !isToolResult(b));
    out.push({ role: "user", content: [...kept, ...missing, ...rest] });
  }

  // A history that ends with tool calls (the turn was cut off) gets their results.
  const last = out.at(-1);
  if (last?.role === "assistant") {
    const calls = last.content.filter(isToolUse);
    if (calls.length) {
      out.push({
        role: "user",
        content: calls.map((c) => ({
          type: "tool_result" as const,
          tool_use_id: c.id,
          content: INTERRUPTED_RESULT,
          is_error: true,
        })),
      });
    }
  }
  return out.filter((m) => m.content.length > 0);
}

/** Appends a user question to a prepared history (merging after tool results). */
export function withQuestion(history: AgentMessage[], question: string): AgentMessage[] {
  const block: ContentBlock = { type: "text", text: question };
  const last = history.at(-1);
  if (last?.role === "user") {
    return [...history.slice(0, -1), { role: "user", content: [...last.content, block] }];
  }
  return [...history, { role: "user", content: [block] }];
}

// ─── Tool result payloads ───────────────────────────────────────────────────

export type UntrustedText = { label: string; text: string; url?: string };

const DATA_END = "\n\n<untrusted_source";

/**
 * A tool result as the model sees it: our own data as JSON first, then any
 * third-party text (a lead's message, website findings) wrapped as untrusted.
 */
export function formatToolResult(data: unknown, untrusted: UntrustedText[] = []): string {
  const json = JSON.stringify(data);
  const parts = untrusted
    .filter((u) => u.text.trim())
    .map((u) => wrapUntrusted({ kind: "untrusted", label: u.label, url: u.url, text: u.text }));
  return [json, ...parts].join("\n\n");
}

/** The JSON data part of a formatted tool result, or null. */
export function toolResultData(content: string): unknown {
  const end = content.indexOf(DATA_END);
  try {
    return JSON.parse(end >= 0 ? content.slice(0, end) : content);
  } catch {
    return null;
  }
}
