import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";

/**
 * Fixed-window counter in Postgres (`rate_limit_buckets`). Returns true while
 * the caller is within `limit` hits per `windowSeconds`. Fails open (allows)
 * if the database call errors, so a limiter outage never locks users out;
 * the failure is logged.
 */
export async function hitRateLimit(
  key: string,
  windowSeconds: number,
  limit: number,
): Promise<boolean> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc("hit_rate_limit", {
    p_key: key,
    p_window_seconds: windowSeconds,
    p_limit: limit,
  });
  if (error) {
    logger.error("rate_limit.error", { key, code: error.code });
    return true;
  }
  return data === true;
}
