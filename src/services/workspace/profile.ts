import "server-only";
import type { Ctx } from "@/lib/auth/session";
import { toAppError } from "@/lib/db/errors";

export async function getProfile(ctx: Ctx): Promise<{ displayName: string | null }> {
  const { data, error } = await ctx.supabase
    .from("profiles")
    .select("display_name")
    .eq("id", ctx.user.id)
    .maybeSingle();
  if (error) throw toAppError(error);
  return { displayName: data?.display_name ?? null };
}

export async function updateDisplayName(ctx: Ctx, displayName: string): Promise<void> {
  const { error } = await ctx.supabase
    .from("profiles")
    .update({ display_name: displayName })
    .eq("id", ctx.user.id);
  if (error) throw toAppError(error);
}
