import "server-only";
import type { Ctx } from "@/lib/auth/session";
import { AppError, toAppError } from "@/lib/db/errors";
import { overrideSchema } from "@/lib/validation/lead";
import { recordAudit } from "@/services/audit/audit";

export type QualificationRequest = { jobId: string; reused: boolean };

/**
 * Enqueues a qualification job for a lead. Reuses a job that is already queued
 * or running, and the request id makes a double submit idempotent.
 */
export async function requestQualification(
  ctx: Ctx,
  leadId: string,
  requestId: string,
  options: { refreshResearch?: boolean } = {},
): Promise<QualificationRequest> {
  if (!ctx.can("ai.run")) throw new AppError("forbidden", "Your role can't run AI qualification.");
  const ws = ctx.workspace.id;

  const { data: lead, error: leadError } = await ctx.supabase
    .from("leads")
    .select("id, archived_at")
    .eq("workspace_id", ws)
    .eq("id", leadId)
    .maybeSingle();
  if (leadError) throw toAppError(leadError);
  if (!lead) throw new AppError("not_found", "That lead doesn't exist in this workspace.");
  if (lead.archived_at)
    throw new AppError("invalid_state", "Restore the lead before qualifying it.");

  const { data: active, error: activeError } = await ctx.supabase
    .from("automation_jobs")
    .select("id")
    .eq("workspace_id", ws)
    .eq("lead_id", leadId)
    .eq("type", "lead.qualify")
    .in("status", ["queued", "running"])
    .limit(1);
  if (activeError) throw toAppError(activeError);
  if (active?.[0]) return { jobId: active[0].id, reused: true };

  const idempotencyKey = `lead.qualify:${leadId}:${requestId}`;
  const { data, error } = await ctx.supabase
    .from("automation_jobs")
    .insert({
      workspace_id: ws,
      type: "lead.qualify",
      payload: options.refreshResearch ? { leadId, refreshResearch: true } : { leadId },
      idempotency_key: idempotencyKey,
      lead_id: leadId,
      max_attempts: 5,
      created_by: ctx.user.id,
    })
    .select("id")
    .single();
  if (error?.code === "23505") {
    const { data: existing, error: e2 } = await ctx.supabase
      .from("automation_jobs")
      .select("id")
      .eq("workspace_id", ws)
      .eq("idempotency_key", idempotencyKey)
      .single();
    if (e2) throw toAppError(e2);
    return { jobId: existing.id, reused: true };
  }
  if (error) {
    const appError = toAppError(error);
    if (appError.kind === "rate_limited") {
      throw new AppError(
        "rate_limited",
        "This demo workspace reached its limit of 30 AI runs per hour. Try again later.",
        error,
      );
    }
    throw appError;
  }
  return { jobId: data.id, reused: false };
}

/** Admin override of the latest score; the original assessment is preserved. */
export async function overrideScore(
  ctx: Ctx,
  assessmentId: string,
  input: { score: number; reason: string },
): Promise<void> {
  if (!ctx.can("score.override"))
    throw new AppError("forbidden", "Only admins can override a score.");
  const parsed = overrideSchema.parse(input);
  const { data, error } = await ctx.supabase.rpc("override_assessment", {
    p_assessment_id: assessmentId,
    p_score: parsed.score,
    p_reason: parsed.reason,
  });
  if (error) throw toAppError(error);
  await recordAudit(ctx, {
    action: "score.override",
    entityType: "lead",
    entityId: data.lead_id,
    after: { score: parsed.score, supersedes: assessmentId },
  });
}
