/**
 * Maps Postgres / PostgREST errors raised by our RPCs and constraints
 * (see supabase/migrations/*_rpc.sql) to stable application error kinds.
 */
export type DbErrorKind =
  | "not_found"
  | "forbidden"
  | "conflict"
  | "invalid_state"
  | "invalid_input"
  | "duplicate"
  | "slot_taken"
  | "rate_limited"
  | "unknown";

export class AppError extends Error {
  constructor(
    readonly kind: DbErrorKind,
    message: string,
    override readonly cause?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}

const BY_CODE: Record<string, DbErrorKind> = {
  P0002: "not_found",
  PGRST116: "not_found",
  "42501": "forbidden",
  "40001": "conflict",
  "55000": "invalid_state",
  "22023": "invalid_input",
  "23514": "invalid_input",
  "23502": "invalid_input",
  "23505": "duplicate",
  "23P01": "slot_taken",
  "54000": "rate_limited",
};

const DEFAULT_MESSAGES: Record<DbErrorKind, string> = {
  not_found: "That record no longer exists.",
  forbidden: "You don't have permission to do that.",
  conflict: "This changed since you opened it. Refresh and try again.",
  invalid_state: "That action isn't available in the current state.",
  invalid_input: "Some of the values are not valid.",
  duplicate: "A record with the same details already exists.",
  slot_taken: "That time slot is already booked.",
  rate_limited: "Too many requests. Please wait a few minutes and try again.",
  unknown: "Something went wrong. Please try again.",
};

export function toAppError(
  error: { code?: string; message?: string } | null | undefined,
): AppError {
  const kind = (error?.code && BY_CODE[error.code]) || "unknown";
  return new AppError(kind, DEFAULT_MESSAGES[kind], error);
}

export function userMessage(error: unknown): string {
  return error instanceof AppError ? error.message : DEFAULT_MESSAGES.unknown;
}
