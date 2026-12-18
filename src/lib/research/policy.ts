/** Research older than this is refreshed the next time the lead is qualified. */
export const RESEARCH_MAX_AGE_DAYS = 30;
/** After a failed run, wait this long before trying the same company again automatically. */
export const FAILED_RETRY_HOURS = 24;
/** Live web research runs per workspace per hour (each run reads up to 3 pages). */
export const LIVE_RESEARCH_PER_HOUR = 20;

export type LatestRun = { status: "completed" | "failed"; createdAt: string } | null;

export type ResearchDecision = { run: true } | { run: false; reason: string };

/** Whether qualification should research the company now. */
export function researchDecision(
  company: { domain: string | null },
  latest: LatestRun,
  options: { refresh: boolean; now?: Date },
): ResearchDecision {
  if (!company.domain) return { run: false, reason: "The company has no website domain" };
  if (options.refresh || !latest) return { run: true };
  const ageMs = (options.now ?? new Date()).getTime() - new Date(latest.createdAt).getTime();
  if (latest.status === "completed" && ageMs < RESEARCH_MAX_AGE_DAYS * 86_400_000) {
    return { run: false, reason: "Using research from the last 30 days" };
  }
  if (latest.status === "failed" && ageMs < FAILED_RETRY_HOURS * 3_600_000) {
    return { run: false, reason: "The last attempt failed less than a day ago" };
  }
  return { run: true };
}
