/** Pipeline stages in board order (matches the `leads.pipeline_stage` check). */
export const PIPELINE_STAGES = [
  "new",
  "researching",
  "qualified",
  "contacted",
  "meeting_scheduled",
  "won",
  "lost",
] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export const CLOSED_STAGES: readonly PipelineStage[] = ["won", "lost"];

export const isPipelineStage = (value: unknown): value is PipelineStage =>
  typeof value === "string" && (PIPELINE_STAGES as readonly string[]).includes(value);

/** Longest reason accepted by `move_lead_stage`. */
export const MAX_REASON_LENGTH = 500;

/** Moving to Lost asks why (optional); every other move happens at once. */
export const asksForReason = (to: PipelineStage) => to === "lost";

/** The stage one step left or right on the board, if any. */
export function neighborStage(stage: PipelineStage, direction: -1 | 1): PipelineStage | null {
  return PIPELINE_STAGES[PIPELINE_STAGES.indexOf(stage) + direction] ?? null;
}
