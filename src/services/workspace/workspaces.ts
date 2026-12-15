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

export type WorkspaceOverview = { leads: number; companies: number; pendingApprovals: number };

export async function getWorkspaceOverview(ctx: Ctx): Promise<WorkspaceOverview> {
  const ws = ctx.workspace.id;
  const count = (table: "leads" | "companies") =>
    ctx.supabase
      .from(table)
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", ws)
      .is("archived_at", null);
  const [leads, companies, approvals] = await Promise.all([
    count("leads"),
    count("companies"),
    ctx.supabase
      .from("email_drafts")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", ws)
      .eq("status", "pending_approval"),
  ]);
  for (const r of [leads, companies, approvals]) if (r.error) throw toAppError(r.error);
  return {
    leads: leads.count ?? 0,
    companies: companies.count ?? 0,
    pendingApprovals: approvals.count ?? 0,
  };
}
