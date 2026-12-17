import "server-only";
import { requireUser, type Ctx } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppError, toAppError } from "@/lib/db/errors";

/**
 * Creates a workspace owned by the current (non-anonymous) user. The RPC
 * creates the workspace, the owner membership and default settings atomically.
 */
export async function createWorkspace(name: string): Promise<string> {
  const user = await requireUser();
  if (user.isAnonymous) throw new AppError("forbidden", "Demo sessions cannot create workspaces.");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_workspace", { p_name: name });
  if (error || !data) throw toAppError(error);
  return data;
}

export async function renameWorkspace(ctx: Ctx, name: string): Promise<void> {
  if (!ctx.can("workspace.manage")) {
    throw new AppError("forbidden", "Only admins can rename the workspace.");
  }
  const { error } = await ctx.supabase
    .from("workspaces")
    .update({ name })
    .eq("id", ctx.workspace.id);
  if (error) throw toAppError(error);
}

export type WorkspaceMember = {
  userId: string;
  displayName: string | null;
  role: string;
  joinedAt: string;
  isYou: boolean;
};

export async function listMembers(ctx: Ctx): Promise<WorkspaceMember[]> {
  const { data, error } = await ctx.supabase
    .from("workspace_members")
    .select("user_id, role, created_at")
    .eq("workspace_id", ctx.workspace.id)
    .order("created_at", { ascending: true });
  if (error) throw toAppError(error);
  const ids = (data ?? []).map((m) => m.user_id);
  const { data: profiles, error: profileError } = ids.length
    ? await ctx.supabase.from("profiles").select("id, display_name").in("id", ids)
    : { data: [], error: null };
  if (profileError) throw toAppError(profileError);
  const names = new Map((profiles ?? []).map((p) => [p.id, p.display_name]));
  return (data ?? []).map((m) => ({
    userId: m.user_id,
    displayName: names.get(m.user_id) ?? null,
    role: m.role,
    joinedAt: m.created_at,
    isYou: m.user_id === ctx.user.id,
  }));
}
