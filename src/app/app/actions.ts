"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { recordId } from "@/lib/validation/ids";
import {
  ACTIVE_WORKSPACE_COOKIE,
  listMyWorkspaces,
  requireMember,
  setActiveWorkspaceCookie,
} from "@/lib/auth/session";
import { AppError, userMessage } from "@/lib/db/errors";
import { logger } from "@/lib/logger";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { exitDemo, resetDemo } from "@/services/demo/demo";
import { markAllNotificationsRead } from "@/services/notifications/notifications";

export type ActionResult = { ok: true } | { ok: false; message: string };

export async function resetDemoAction(): Promise<ActionResult> {
  let workspaceId: string;
  try {
    workspaceId = await resetDemo(await requireMember("viewer"));
  } catch (error) {
    logger.warn("demo.reset_failed", { error });
    return { ok: false, message: userMessage(error) };
  }
  await setActiveWorkspaceCookie(workspaceId);
  redirect("/app?demo=reset");
}

export async function exitDemoAction(): Promise<ActionResult> {
  try {
    await exitDemo(await requireMember("viewer"));
  } catch (error) {
    logger.warn("demo.exit_failed", { error });
    return { ok: false, message: userMessage(error) };
  }
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: "local" });
  (await cookies()).delete(ACTIVE_WORKSPACE_COOKIE);
  redirect("/");
}

export async function switchWorkspaceAction(workspaceId: string): Promise<ActionResult> {
  const id = recordId.safeParse(workspaceId);
  const target = id.success ? (await listMyWorkspaces()).find((w) => w.id === id.data) : undefined;
  if (!target) {
    return { ok: false, message: userMessage(new AppError("not_found", "Workspace not found.")) };
  }
  await setActiveWorkspaceCookie(target.id);
  redirect("/app");
}

export async function markNotificationsReadAction(): Promise<ActionResult> {
  try {
    await markAllNotificationsRead(await requireMember("viewer"));
    refresh();
    return { ok: true };
  } catch (error) {
    return { ok: false, message: userMessage(error) };
  }
}
