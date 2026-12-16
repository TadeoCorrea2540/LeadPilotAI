import type { AiProvider } from "@/lib/ai/types";
import type { DbClient } from "@/lib/supabase/server";
import type { Tables } from "@/types/database.types";

export type Job = Tables<"automation_jobs">;

/** Result a handler reports when it finished without throwing. */
export type JobOutcome = { status: "succeeded" | "needs_review"; summary?: string };

export type JobDeps = {
  /** Overrides the provider chosen for the workspace (tests). */
  aiProvider?: AiProvider;
};

export type JobHandler = (db: DbClient, job: Job, deps: JobDeps) => Promise<JobOutcome>;

/**
 * A failure that retrying cannot fix (bad input, unusable AI output, lead gone).
 * `flagLead` marks the job's lead for human review.
 */
export class PermanentJobError extends Error {
  constructor(
    message: string,
    readonly flagLead = true,
  ) {
    super(message);
    this.name = "PermanentJobError";
  }
}
