import "server-only";
import type { Ctx } from "@/lib/auth/session";
import { AppError, toAppError } from "@/lib/db/errors";
import { AiError, ZERO_USAGE } from "@/lib/ai/errors";
import { estimateCost } from "@/lib/ai/pricing";
import { prepareHistory, withQuestion } from "@/lib/ai/agent/history";
import { agentModelFor, type AgentChoice } from "@/lib/ai/agent/registry";
import { toolSpecs } from "@/lib/ai/agent/tools";
import {
  isToolUse,
  type AgentMessage,
  type ContentBlock,
  type ToolResultBlock,
} from "@/lib/ai/agent/types";
import { buildSystemPrompt, PROMPT_VERSION } from "@/lib/ai/prompts/agent/v1";
import type { AiUsage } from "@/lib/ai/types";
import { serverEnv } from "@/lib/env/server";
import { logger } from "@/lib/logger";
import { hitRateLimit } from "@/lib/security/rate-limit";
import type { Json } from "@/types/database.types";
import { recordAiUsage } from "@/services/ai/usage";
import { runTool, type ToolRef } from "./tools";

export const AGENT_LIMITS = {
  /** Model calls per question (each tool round is one call). */
  maxModelCalls: 6,
  /** Stored messages per conversation before a new one is needed. */
  maxHistoryMessages: 120,
  maxQuestionChars: 2000,
  /** Questions per person per workspace per hour. */
  questionsPerHour: 40,
  maxTokens: 8000,
} as const;

export type AgentEvent =
  | { type: "conversation"; id: string; title: string; simulated: boolean; model: string }
  | { type: "text"; delta: string }
  | { type: "tool_call"; id: string; name: string; input: unknown }
  | {
      type: "tool_result";
      id: string;
      name: string;
      status: "succeeded" | "failed" | "denied";
      summary: string;
      refs: ToolRef[];
    }
  | { type: "notice"; message: string }
  | {
      type: "done";
      inputTokens: number;
      outputTokens: number;
      estimatedCostUsd: number | null;
      simulated: boolean;
    }
  | { type: "error"; message: string };

export type AgentRun = (emit: (e: AgentEvent) => void, signal?: AbortSignal) => Promise<void>;

const addUsage = (a: AiUsage, b: AiUsage): AiUsage => ({
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
  cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
  cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
});

const titleFor = (question: string) => {
  const t = question.replace(/\s+/g, " ").trim();
  return t.length > 80 ? `${t.slice(0, 79)}…` : t;
};

const AI_ERROR_MESSAGES: Partial<Record<AiError["code"], string>> = {
  rate_limited: "The AI provider is rate limiting requests. Try again in a minute.",
  overloaded: "The AI provider is overloaded. Try again in a minute.",
  timeout: "The AI provider took too long to answer. Try again.",
  network: "Couldn't reach the AI provider. Try again.",
  auth: "The AI provider rejected the API key. An admin needs to check the configuration.",
};

/**
 * Checks everything that can be refused before a response starts streaming
 * (role, rate limit, the conversation), then returns the run itself.
 *
 * The run is the tool loop: each model turn may ask for tools; each call is
 * validated, authorized with the caller's role, executed, logged in
 * agent_tool_calls and answered; the loop stops when the model answers, after
 * AGENT_LIMITS.maxModelCalls, or when the person disconnects.
 */
export async function startAgentChat(
  ctx: Ctx,
  input: {
    conversationId: string | null;
    message: string;
    /** Called for each background job a tool queued, so the caller can run it. */
    onJobQueued?: (jobId: string) => void;
  },
  deps: { agent?: AgentChoice } = {},
): Promise<AgentRun> {
  if (!ctx.can("ai.run"))
    throw new AppError(
      "forbidden",
      "Your role can view the agent page but not chat with the agent.",
    );
  const question = input.message.trim();
  if (!question) throw new AppError("invalid_input", "Type a question first.");
  if (question.length > AGENT_LIMITS.maxQuestionChars)
    throw new AppError(
      "invalid_input",
      `Questions can be up to ${AGENT_LIMITS.maxQuestionChars} characters.`,
    );

  const ws = ctx.workspace.id;
  const choice = deps.agent ?? agentModelFor({ isDemo: ctx.isDemo });
  const simulated = choice.model.simulated;

  const allowed = await hitRateLimit(
    `agent:${ws}:${ctx.user.id}`,
    3600,
    AGENT_LIMITS.questionsPerHour,
  );
  if (!allowed)
    throw new AppError(
      "rate_limited",
      `You can ask the agent up to ${AGENT_LIMITS.questionsPerHour} questions per hour. Try again later.`,
    );

  // Load or start the conversation (RLS: only the person's own conversations are visible).
  let conversation: { id: string; title: string; is_simulated: boolean };
  let stored: AgentMessage[] = [];
  let nextSequence = 0;
  if (input.conversationId) {
    const { data, error } = await ctx.supabase
      .from("agent_conversations")
      .select("id, title, is_simulated")
      .eq("workspace_id", ws)
      .eq("user_id", ctx.user.id)
      .eq("id", input.conversationId)
      .maybeSingle();
    if (error) throw toAppError(error);
    if (!data) throw new AppError("not_found", "That conversation doesn't exist.");
    if (data.is_simulated !== simulated)
      throw new AppError(
        "invalid_state",
        `This conversation used the ${data.is_simulated ? "simulated" : "live"} agent. Start a new conversation.`,
      );
    const { data: rows, error: mErr } = await ctx.supabase
      .from("agent_messages")
      .select("sequence, role, content")
      .eq("workspace_id", ws)
      .eq("conversation_id", data.id)
      .order("sequence", { ascending: true })
      .limit(AGENT_LIMITS.maxHistoryMessages + 1);
    if (mErr) throw toAppError(mErr);
    if ((rows?.length ?? 0) > AGENT_LIMITS.maxHistoryMessages)
      throw new AppError(
        "invalid_state",
        "This conversation is long. Start a new one to keep answers fast.",
      );
    stored = (rows ?? []).map((r) => ({
      role: r.role as AgentMessage["role"],
      content: Array.isArray(r.content) ? (r.content as ContentBlock[]) : [],
    }));
    nextSequence = (rows?.at(-1)?.sequence ?? -1) + 1;
    conversation = data;
  } else {
    const { data, error } = await ctx.supabase
      .from("agent_conversations")
      .insert({
        workspace_id: ws,
        user_id: ctx.user.id,
        title: titleFor(question),
        is_simulated: simulated,
      })
      .select("id, title, is_simulated")
      .single();
    if (error) throw toAppError(error);
    conversation = data;
  }

  return async (emit, signal) => {
    const conversationId = conversation.id;
    const system = buildSystemPrompt({
      workspaceName: ctx.workspace.name,
      today: new Date().toISOString().slice(0, 10),
    });
    const tools = toolSpecs();
    let messages = withQuestion(prepareHistory(stored), question);
    let total: AiUsage = ZERO_USAGE;
    let costUsd: number | null = simulated ? null : 0;

    const append = async (role: AgentMessage["role"], content: ContentBlock[], model?: string) => {
      const { error } = await ctx.supabase.from("agent_messages").insert({
        workspace_id: ws,
        conversation_id: conversationId,
        sequence: nextSequence++,
        role,
        content: content as unknown as Json[],
        model: model?.slice(0, 100) ?? null,
        prompt_version: role === "assistant" ? PROMPT_VERSION : null,
        is_simulated: simulated,
      });
      if (error) throw toAppError(error);
    };

    const usageRow = (
      usage: AiUsage,
      model: string,
      latencyMs: number,
      success: boolean,
      errorCode?: string,
    ) =>
      recordAiUsage(ctx.supabase, {
        workspaceId: ws,
        provider: choice.model.name,
        model,
        task: "agent",
        usage,
        latencyMs,
        success,
        errorCode,
        simulated,
        correlationId: conversationId,
        createdBy: ctx.user.id,
      });

    emit({
      type: "conversation",
      id: conversationId,
      title: conversation.title,
      simulated,
      model: choice.modelId,
    });

    try {
      await append("user", [{ type: "text", text: question }]);

      for (let call = 0; ; call++) {
        if (signal?.aborted) return;
        if (call >= AGENT_LIMITS.maxModelCalls) {
          emit({
            type: "notice",
            message:
              "I stopped after several steps without a final answer. Try a narrower question.",
          });
          break;
        }

        let result;
        try {
          result = await choice.model.turn({
            model: choice.modelId,
            system,
            messages,
            tools,
            maxTokens: AGENT_LIMITS.maxTokens,
            effort: "medium",
            onText: (delta) => emit({ type: "text", delta }),
            signal,
          });
        } catch (error) {
          const ai = error instanceof AiError ? error : null;
          if (!ai) logger.error("agent.model_failed", { conversationId, error });
          await usageRow(
            ai?.details.usage ?? ZERO_USAGE,
            ai?.details.model ?? choice.modelId,
            ai?.details.latencyMs ?? 0,
            false,
            ai?.code ?? "provider_error",
          );
          if (signal?.aborted) return;
          emit({
            type: "error",
            message:
              (ai && AI_ERROR_MESSAGES[ai.code]) ??
              "The agent couldn't answer this time. Try again.",
          });
          return;
        }

        total = addUsage(total, result.usage);
        await usageRow(
          result.usage,
          result.model,
          result.latencyMs,
          result.stopReason !== "refusal",
          result.stopReason === "refusal" ? "refusal" : undefined,
        );
        if (costUsd !== null) {
          const c = estimateCost(result.model, result.usage, serverEnv().AI_PRICING_JSON);
          costUsd = c ? costUsd + c.usd : costUsd;
        }

        // Check why the model stopped before acting on what it wrote.
        if (result.stopReason === "refusal") {
          emit({ type: "notice", message: "The model declined to answer this request." });
          break;
        }
        await append("assistant", result.content, result.model);
        messages = [...messages, { role: "assistant", content: result.content }];

        if (result.stopReason === "max_tokens") {
          emit({ type: "notice", message: "The answer was cut off because it got too long." });
          break;
        }
        const calls = result.content.filter(isToolUse);
        if (result.stopReason !== "tool_use" || calls.length === 0) break;

        const results: ToolResultBlock[] = [];
        for (const c of calls) {
          if (signal?.aborted) break;
          emit({ type: "tool_call", id: c.id, name: c.name, input: c.input });
          const started = performance.now();
          const outcome = await runTool(ctx, c);
          if (outcome.jobId) input.onJobQueued?.(outcome.jobId);
          const durationMs = Math.round(performance.now() - started);
          const inputJson = JSON.stringify(c.input ?? {});
          const { error: logError } = await ctx.supabase.from("agent_tool_calls").insert({
            workspace_id: ws,
            conversation_id: conversationId,
            user_id: ctx.user.id,
            tool_use_id: c.id.slice(0, 100),
            tool_name: c.name.slice(0, 64) || "unknown",
            input: (inputJson.length <= 8000 ? (c.input ?? {}) : { truncated: true }) as {
              [key: string]: Json;
            },
            status: outcome.status,
            summary: outcome.summary.slice(0, 500),
            duration_ms: durationMs,
            is_simulated: simulated,
          });
          // The log is the record of what the agent did: no log, no result.
          if (logError) throw toAppError(logError);
          emit({
            type: "tool_result",
            id: c.id,
            name: c.name,
            status: outcome.status,
            summary: outcome.summary,
            refs: outcome.refs,
          });
          results.push({
            type: "tool_result",
            tool_use_id: c.id,
            content: outcome.content,
            ...(outcome.status === "succeeded" ? {} : { is_error: true }),
          });
        }
        if (signal?.aborted) return;
        await append("user", results);
        messages = [...messages, { role: "user", content: results }];
      }

      await ctx.supabase
        .from("agent_conversations")
        .update({ updated_at: new Date().toISOString() })
        .eq("workspace_id", ws)
        .eq("id", conversationId);

      emit({
        type: "done",
        inputTokens: total.inputTokens + total.cacheReadTokens + total.cacheWriteTokens,
        outputTokens: total.outputTokens,
        estimatedCostUsd: costUsd,
        simulated,
      });
    } catch (error) {
      logger.error("agent.chat_failed", {
        conversationId,
        promptVersion: PROMPT_VERSION,
        error,
      });
      emit({ type: "error", message: "Something went wrong while answering. Try again." });
    }
  };
}
