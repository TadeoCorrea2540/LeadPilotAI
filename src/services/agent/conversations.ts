import "server-only";
import type { Ctx } from "@/lib/auth/session";
import { AppError, toAppError } from "@/lib/db/errors";
import { isText, isToolUse, type ContentBlock } from "@/lib/ai/agent/types";
import { recordId } from "@/lib/validation/ids";
import { recordAudit } from "@/services/audit/audit";

export type TranscriptPart =
  | { type: "text"; text: string }
  | { type: "tool"; id: string; name: string; status: string | null; summary: string | null };

export type TranscriptItem =
  { role: "user"; text: string } | { role: "assistant"; parts: TranscriptPart[] };

export type Transcript = {
  id: string;
  title: string;
  isSimulated: boolean;
  items: TranscriptItem[];
};

/** One of the signed-in person's conversations, as display items. */
export async function getTranscript(ctx: Ctx, conversationId: string): Promise<Transcript | null> {
  if (!recordId.safeParse(conversationId).success) return null;
  const ws = ctx.workspace.id;
  const { data: c, error } = await ctx.supabase
    .from("agent_conversations")
    .select("id, title, is_simulated")
    .eq("workspace_id", ws)
    .eq("user_id", ctx.user.id)
    .eq("id", conversationId)
    .maybeSingle();
  if (error) throw toAppError(error);
  if (!c) return null;

  const [messages, calls] = await Promise.all([
    ctx.supabase
      .from("agent_messages")
      .select("role, content")
      .eq("workspace_id", ws)
      .eq("conversation_id", c.id)
      .order("sequence", { ascending: true })
      .limit(500),
    ctx.supabase
      .from("agent_tool_calls")
      .select("tool_use_id, status, summary")
      .eq("workspace_id", ws)
      .eq("conversation_id", c.id)
      .limit(1000),
  ]);
  if (messages.error) throw toAppError(messages.error);
  if (calls.error) throw toAppError(calls.error);
  const log = new Map((calls.data ?? []).map((t) => [t.tool_use_id, t]));

  const items: TranscriptItem[] = [];
  for (const m of messages.data ?? []) {
    const blocks = (Array.isArray(m.content) ? m.content : []) as ContentBlock[];
    if (m.role === "user") {
      for (const b of blocks.filter(isText)) items.push({ role: "user", text: b.text });
      continue;
    }
    let last = items.at(-1);
    if (last?.role !== "assistant") {
      last = { role: "assistant", parts: [] };
      items.push(last);
    }
    for (const b of blocks) {
      if (isText(b) && b.text.trim()) last.parts.push({ type: "text", text: b.text });
      else if (isToolUse(b)) {
        const entry = log.get(b.id);
        last.parts.push({
          type: "tool",
          id: b.id,
          name: b.name,
          status: entry?.status ?? null,
          summary: entry?.summary ?? null,
        });
      }
    }
  }
  return { id: c.id, title: c.title, isSimulated: c.is_simulated, items };
}

/** Deletes one of the person's own conversations. The tool-call log is kept. */
export async function deleteConversation(ctx: Ctx, conversationId: string): Promise<void> {
  if (!recordId.safeParse(conversationId).success)
    throw new AppError("not_found", "That conversation doesn't exist.");
  const { data, error } = await ctx.supabase
    .from("agent_conversations")
    .delete()
    .eq("workspace_id", ctx.workspace.id)
    .eq("user_id", ctx.user.id)
    .eq("id", conversationId)
    .select("id");
  if (error) throw toAppError(error);
  if (!data?.length) throw new AppError("not_found", "That conversation doesn't exist.");
  await recordAudit(ctx, {
    action: "agent.conversation_deleted",
    entityType: "agent_conversation",
    entityId: conversationId,
  });
}
