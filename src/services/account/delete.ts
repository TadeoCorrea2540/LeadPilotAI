import "server-only";
import type { SessionUser } from "@/lib/auth/session";
import { AppError, toAppError } from "@/lib/db/errors";
import { logger } from "@/lib/logger";
import { hitRateLimit } from "@/lib/security/rate-limit";
import { createSupabaseStatelessClient } from "@/lib/supabase/stateless";

const ATTEMPTS_PER_HOUR = 10;

/** The password didn't match; shown next to the field. */
export class WrongPasswordError extends AppError {
  constructor() {
    super("forbidden", "That password is incorrect.");
  }
}

/**
 * Permanently deletes the signed-in person's account and every workspace only they own.
 * The password is checked by signing in again on a separate client; the RPC then requires
 * that fresh sign-in, so the database enforces the check too. The caller clears the cookies.
 */
export async function deleteAccount(user: SessionUser, password: string): Promise<void> {
  if (user.isAnonymous || !user.email)
    throw new AppError("forbidden", "Demo sessions don't have an account. Use Exit demo instead.");
  if (!(await hitRateLimit(`account-delete:${user.id}`, 3600, ATTEMPTS_PER_HOUR)))
    throw new AppError("rate_limited", "Too many attempts. Wait a while and try again.");

  const client = createSupabaseStatelessClient();
  const { data, error } = await client.auth.signInWithPassword({ email: user.email, password });
  if (error) {
    if (error.code === "invalid_credentials") throw new WrongPasswordError();
    logger.warn("account.delete_check_failed", { code: error.code, status: error.status });
    throw new AppError(
      error.status === 429 ? "rate_limited" : "unknown",
      error.status === 429
        ? "Too many attempts. Wait a while and try again."
        : "Your password could not be checked. Nothing was deleted; try again.",
    );
  }
  // The session's email could have changed since its token was issued.
  if (data.user.id !== user.id) {
    await client.auth.signOut({ scope: "local" });
    throw new AppError("conflict", "Your session is out of date. Sign in again, then retry.");
  }

  const { data: workspaces, error: deleteError } = await client.rpc("delete_my_account");
  if (deleteError) {
    await client.auth.signOut({ scope: "local" });
    logger.warn("account.delete_failed", { code: deleteError.code });
    if (deleteError.code === "55000")
      throw new AppError(
        "invalid_state",
        "A workspace you own has other members and no other owner. Make someone else an owner first.",
      );
    throw toAppError(deleteError);
  }
  logger.info("account.deleted", { userId: user.id, workspaces });
}
