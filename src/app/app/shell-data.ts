import "server-only";
import { cache } from "react";
import { listMyWorkspaces, requireMember } from "@/lib/auth/session";
import { formatTimeAgo, formatTimeLeft } from "@/lib/format/time";
import { listNotifications } from "@/services/notifications/notifications";
import { getProfile } from "@/services/workspace/profile";

/**
 * Everything the app shell shows about the session, loaded once per request
 * (several Suspense islands in the layout share it).
 */
export const loadShell = cache(async () => {
  const ctx = await requireMember("viewer");
  const [workspaces, notifications, profile] = await Promise.all([
    listMyWorkspaces(),
    listNotifications(ctx),
    getProfile(ctx),
  ]);
  const now = new Date();
  return {
    user: {
      id: ctx.user.id,
      email: ctx.user.email,
      isAnonymous: ctx.user.isAnonymous,
      displayName: ctx.user.isAnonymous ? "Demo visitor" : (profile.displayName ?? ctx.user.email),
    },
    workspace: {
      id: ctx.workspace.id,
      name: ctx.workspace.name,
      role: ctx.role,
      isDemo: ctx.isDemo,
      expiresIn: ctx.workspace.demoExpiresAt
        ? formatTimeLeft(ctx.workspace.demoExpiresAt, now)
        : null,
    },
    workspaces: workspaces.map((w) => ({ id: w.id, name: w.name, isDemo: w.isDemo, role: w.role })),
    notifications: {
      unread: notifications.unread,
      items: notifications.items.map((n) => ({ ...n, timeAgo: formatTimeAgo(n.createdAt, now) })),
    },
  };
});

export type ShellData = Awaited<ReturnType<typeof loadShell>>;
