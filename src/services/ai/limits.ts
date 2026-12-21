import "server-only";
import type { Ctx } from "@/lib/auth/session";
import { AppError } from "@/lib/db/errors";

/** Mirrors enforce_demo_ai_quota() (the database enforces it). */
const AI_RUNS_PER_HOUR = { demo: 30, live: 300 } as const;

export function aiRunLimitError(ctx: Ctx, cause: unknown): AppError {
  const message = ctx.isDemo
    ? `This demo workspace reached its limit of ${AI_RUNS_PER_HOUR.demo} AI runs per hour. Try again later.`
    : `This workspace reached its limit of ${AI_RUNS_PER_HOUR.live} AI runs per hour. Try again later.`;
  return new AppError("rate_limited", message, cause);
}
