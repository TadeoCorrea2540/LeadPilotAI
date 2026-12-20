/**
 * Retry policy for background jobs: which failures are worth another attempt,
 * how long to wait, and which job types may ever be run again.
 */

/**
 * Job types whose handlers are idempotent (a repeat finds the work done or
 * redoes it harmlessly). Same list as `public.job_is_safe_to_retry` (SQL).
 * `email.send` and `calendar.create` are deliberately absent: after an unclear
 * failure the email or event may already exist, so a person resolves them.
 * `integration.test` runs once because a person is waiting for its answer.
 */
export const SAFE_TO_RETRY_JOB_TYPES = [
  "lead.qualify",
  "ai.email_draft",
  "crm.sync",
  "calendar.update",
  "calendar.cancel",
  "gmail.ingest",
  "recovery.sweep",
] as const;

/** Types a person or workflow G may queue again after a failure (the sweep re-runs on its own). */
export const MANUALLY_RETRYABLE_JOB_TYPES = SAFE_TO_RETRY_JOB_TYPES.filter(
  (t) => t !== "recovery.sweep",
);

export const isSafeToRetry = (type: string) =>
  (SAFE_TO_RETRY_JOB_TYPES as readonly string[]).includes(type);

export type FailureClass = { transient: boolean; reason: string };

/** Postgres error classes worth retrying: serialization, deadlock, cancel, connection, resources, rate limit. */
const TRANSIENT_SQLSTATE = /^(40001|40P01|57014|08...|53...|54000|57P0.)$/;

/**
 * Classifies a job failure. Errors that know their kind say so (`transient`
 * on our provider errors, `outcomeUnknown` on sends: never retried); a
 * Postgres error by its SQLSTATE; timeouts and dropped connections are
 * transient. Anything else is treated as transient, which the attempt limit
 * bounds: a bug fails after a few tries instead of being dropped on the first.
 */
export function classifyFailure(error: unknown): FailureClass {
  if (error && typeof error === "object") {
    const e = error as {
      name?: unknown;
      transient?: unknown;
      outcomeUnknown?: unknown;
      code?: unknown;
    };
    if (e.name === "PermanentJobError") return { transient: false, reason: "permanent" };
    if (typeof e.outcomeUnknown === "boolean")
      return { transient: false, reason: e.outcomeUnknown ? "outcome_unknown" : "send_refused" };
    if (typeof e.transient === "boolean")
      return { transient: e.transient, reason: e.transient ? "provider_busy" : "provider_refused" };
    if (e.name === "TimeoutError" || e.name === "AbortError")
      return { transient: true, reason: "timeout" };
    if (typeof e.code === "string" && /^[0-9A-Z]{5}$/.test(e.code))
      return TRANSIENT_SQLSTATE.test(e.code)
        ? { transient: true, reason: `db_${e.code}` }
        : { transient: false, reason: `db_${e.code}` };
    if (e.name === "TypeError" && /fetch failed|network/i.test(String((error as Error).message)))
      return { transient: true, reason: "network" };
  }
  return { transient: true, reason: "unknown" };
}

export const RETRY_BASE_SECONDS = 30;
export const RETRY_CAP_SECONDS = 3600;

/**
 * Exponential backoff with jitter for the retry after attempt `attempt`
 * (1-based): the ceiling doubles from 60 s up to an hour, and the delay is
 * drawn from its upper half, so jobs that failed together don't all return
 * at the same moment yet never retry sooner than half the ceiling.
 */
export function retryDelaySeconds(attempt: number, random: () => number = Math.random): number {
  const ceiling = Math.min(RETRY_CAP_SECONDS, RETRY_BASE_SECONDS * 2 ** Math.max(1, attempt));
  const r = Math.min(Math.max(random(), 0), 1);
  return Math.round(ceiling / 2 + (ceiling / 2) * r);
}

/** What the worker does with a failed attempt. */
export function decideAfterFailure(args: {
  type: string;
  error: unknown;
  attempts: number;
  maxAttempts: number;
  random?: () => number;
}):
  | { action: "retry"; delaySeconds: number; reason: string }
  | { action: "dead" | "failed"; reason: string } {
  const failure = classifyFailure(args.error);
  if (!failure.transient) return { action: "failed", reason: failure.reason };
  if (!isSafeToRetry(args.type)) return { action: "failed", reason: "not_retryable" };
  if (args.attempts >= args.maxAttempts) return { action: "dead", reason: failure.reason };
  return {
    action: "retry",
    delaySeconds: retryDelaySeconds(args.attempts, args.random),
    reason: failure.reason,
  };
}
