import "server-only";
import type { Ctx } from "@/lib/auth/session";
import { AppError, toAppError } from "@/lib/db/errors";
import {
  pipelineStats,
  stageSince,
  type BoardLead,
  type PipelineStats,
} from "@/lib/pipeline/board";
import { isPipelineStage, type PipelineStage } from "@/lib/pipeline/stages";

/** Leads read for the board; a workspace past this is told so. */
const BOARD_LIMIT = 2_000;

export type PipelineBoard = {
  leads: BoardLead[];
  stats: PipelineStats;
  truncated: boolean;
};

export async function getPipelineBoard(ctx: Ctx): Promise<PipelineBoard> {
  const ws = ctx.workspace.id;
  const [leads, events] = await Promise.all([
    ctx.supabase
      .from("leads")
      .select("id, full_name, company_name, qualification, ai_score, pipeline_stage, received_at")
      .eq("workspace_id", ws)
      .is("archived_at", null)
      .order("received_at", { ascending: false })
      .limit(BOARD_LIMIT),
    ctx.supabase
      .from("pipeline_events")
      .select("lead_id, to_stage, created_at")
      .eq("workspace_id", ws)
      .order("created_at", { ascending: false })
      .limit(10_000),
  ]);
  if (leads.error) throw toAppError(leads.error);
  if (events.error) throw toAppError(events.error);

  const rows = (leads.data ?? []).filter((l) => isPipelineStage(l.pipeline_stage));
  const stageEvents = (events.data ?? []).map((e) => ({
    leadId: e.lead_id,
    toStage: e.to_stage,
    createdAt: e.created_at,
  }));
  const since = stageSince(
    rows.map((l) => ({ id: l.id, stage: l.pipeline_stage, receivedAt: l.received_at })),
    stageEvents,
  );
  const board: BoardLead[] = rows.map((l) => ({
    id: l.id,
    name: l.full_name,
    company: l.company_name,
    qualification: l.qualification,
    score: l.ai_score,
    stage: l.pipeline_stage as PipelineStage,
    receivedAt: l.received_at,
    stageSince: since.get(l.id) ?? l.received_at,
  }));
  const ids = new Set(board.map((l) => l.id));
  return {
    leads: board,
    stats: pipelineStats(
      board,
      stageEvents.filter((e) => ids.has(e.leadId)),
      new Date(),
    ),
    truncated: (leads.data?.length ?? 0) >= BOARD_LIMIT,
  };
}

export type MoveInput = {
  leadId: string;
  to: PipelineStage;
  /** The stage the person saw; a different current stage is a conflict. */
  expected: PipelineStage;
  reason?: string | null;
};

export async function moveLeadStage(ctx: Ctx, input: MoveInput): Promise<void> {
  if (!ctx.can("pipeline.move")) {
    throw new AppError("forbidden", "Your role can view the pipeline but not move leads.");
  }
  const { error } = await ctx.supabase.rpc("move_lead_stage", {
    p_lead_id: input.leadId,
    p_to_stage: input.to,
    p_expected_stage: input.expected,
    p_reason: input.reason ?? undefined,
  });
  if (!error) return;
  const appError = toAppError(error);
  if (appError.kind === "conflict") {
    throw new AppError(
      "conflict",
      "Someone else moved this lead a moment ago. The board now shows where it is.",
      error,
    );
  }
  if (appError.kind === "invalid_state") {
    throw new AppError("invalid_state", "Archived leads can't be moved. Restore it first.", error);
  }
  throw appError;
}
