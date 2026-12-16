import "server-only";
import type { Ctx } from "@/lib/auth/session";
import { toAppError } from "@/lib/db/errors";

export type NotificationItem = {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  createdAt: string;
  read: boolean;
};

/** Latest notifications for the current user in the active workspace. */
export async function listNotifications(
  ctx: Ctx,
  limit = 20,
): Promise<{ items: NotificationItem[]; unread: number }> {
  const [list, unread] = await Promise.all([
    ctx.supabase
      .from("notifications")
      .select("id, title, body, link, created_at, read_at")
      .eq("workspace_id", ctx.workspace.id)
      .eq("user_id", ctx.user.id)
      .order("created_at", { ascending: false })
      .limit(limit),
    ctx.supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", ctx.workspace.id)
      .eq("user_id", ctx.user.id)
      .is("read_at", null),
  ]);
  if (list.error) throw toAppError(list.error);
  if (unread.error) throw toAppError(unread.error);
  return {
    items: (list.data ?? []).map((n) => ({
      id: n.id,
      title: n.title,
      body: n.body,
      link: n.link,
      createdAt: n.created_at,
      read: n.read_at !== null,
    })),
    unread: unread.count ?? 0,
  };
}

export async function markAllNotificationsRead(ctx: Ctx): Promise<void> {
  const { error } = await ctx.supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("workspace_id", ctx.workspace.id)
    .eq("user_id", ctx.user.id)
    .is("read_at", null);
  if (error) throw toAppError(error);
}
