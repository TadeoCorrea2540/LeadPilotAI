"use server";

import { requireMember } from "@/lib/auth/session";
import { userMessage } from "@/lib/db/errors";
import { recordId } from "@/lib/validation/ids";
import { deleteConversation } from "@/services/agent/conversations";

export async function deleteConversationAction(
  conversationId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const id = recordId.safeParse(conversationId);
  if (!id.success) return { ok: false, message: "That conversation doesn't exist." };
  try {
    const ctx = await requireMember("viewer");
    await deleteConversation(ctx, id.data);
    return { ok: true };
  } catch (error) {
    return { ok: false, message: userMessage(error) };
  }
}
