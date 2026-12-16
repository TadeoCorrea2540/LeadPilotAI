import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createSupabaseServerClient, type DbClient } from "@/lib/supabase/server";
import { AppError } from "@/lib/db/errors";
import { can, isRole, PERMISSIONS, roleAtLeast, type Permission, type Role } from "./permissions";

export const ACTIVE_WORKSPACE_COOKIE = "lp-ws";

/** Remembers the active workspace. Readers still verify membership (requireMember). */
export async function setActiveWorkspaceCookie(workspaceId: string): Promise<void> {
  (await cookies()).set(ACTIVE_WORKSPACE_COOKIE, workspaceId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}

export type SessionUser = { id: string; email: string | null; isAnonymous: boolean };

export type WorkspaceSummary = {
  id: string;
  name: string;
  slug: string;
  isDemo: boolean;
  demoExpiresAt: string | null;
  role: Role;
};

/** Request context every service receives. Built only by requireMember(). */
export type Ctx = {
  supabase: DbClient;
  user: SessionUser;
  workspace: WorkspaceSummary;
  role: Role;
  isDemo: boolean;
  can: (permission: Permission) => boolean;
};

/** Verified user for this request (JWT checked by Supabase), or null. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;
  return {
    id: claims.sub,
    email: typeof claims.email === "string" && claims.email ? claims.email : null,
    isAnonymous: claims.is_anonymous === true,
  };
});

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");
  return user;
}

/** All workspaces the current user belongs to (RLS-filtered). */
export const listMyWorkspaces = cache(async (): Promise<WorkspaceSummary[]> => {
  const user = await getSessionUser();
  if (!user) return [];
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("workspace_members")
    .select("role, workspaces!inner(id, name, slug, is_demo, demo_expires_at)")
    .eq("user_id", user.id)
    .order("created_at", { ascending: true });
  if (error) throw new AppError("unknown", "Could not load workspaces", error);
  return (data ?? []).flatMap((row) => {
    const ws = row.workspaces;
    if (!ws || !isRole(row.role)) return [];
    return [
      {
        id: ws.id,
        name: ws.name,
        slug: ws.slug,
        isDemo: ws.is_demo,
        demoExpiresAt: ws.demo_expires_at,
        role: row.role,
      },
    ];
  });
});

/**
 * Resolves the active workspace for the signed-in user and checks that their
 * role satisfies `required` (a permission or a minimum role). The workspace id
 * comes from a cookie but is only trusted after matching a membership row.
 *
 * Redirects to /sign-in (no session) or /onboarding (no workspace); throws
 * AppError("forbidden") when the role is insufficient.
 */
export async function requireMember(required: Permission | Role = "viewer"): Promise<Ctx> {
  const user = await requireUser();
  const workspaces = await listMyWorkspaces();
  if (workspaces.length === 0) redirect(user.isAnonymous ? "/demo" : "/onboarding");

  const preferred = (await cookies()).get(ACTIVE_WORKSPACE_COOKIE)?.value;
  const workspace = workspaces.find((w) => w.id === preferred) ?? workspaces[0]!;

  const minRole: Role = isRole(required) ? required : PERMISSIONS[required];
  if (!roleAtLeast(workspace.role, minRole)) {
    throw new AppError("forbidden", "You don't have permission to do that.");
  }

  return {
    supabase: await createSupabaseServerClient(),
    user,
    workspace,
    role: workspace.role,
    isDemo: workspace.isDemo,
    can: (permission) => can(workspace.role, permission),
  };
}
