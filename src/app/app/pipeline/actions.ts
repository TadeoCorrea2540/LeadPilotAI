"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/auth/session";
import { AppError, userMessage } from "@/lib/db/errors";
import { MAX_REASON_LENGTH, PIPELINE_STAGES } from "@/lib/pipeline/stages";
import { recordId } from "@/lib/validation/ids";
import { moveLeadStage } from "@/services/pipeline/pipeline";

const moveSchema = z.object({
  leadId: recordId,
  to: z.enum(PIPELINE_STAGES),
  expected: z.enum(PIPELINE_STAGES),
  reason: z.string().trim().max(MAX_REASON_LENGTH).optional(),
});

export type MoveResult = { ok: true } | { ok: false; message: string };

export async function moveLeadStageAction(input: z.input<typeof moveSchema>): Promise<MoveResult> {
  const parsed = moveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "That move isn't valid." };
  try {
    await moveLeadStage(await requireMember("pipeline.move"), parsed.data);
    refresh();
    return { ok: true };
  } catch (error) {
    // A conflict means the board is stale: show the current state either way.
    if (error instanceof AppError && error.kind === "conflict") refresh();
    return { ok: false, message: userMessage(error) };
  }
}
