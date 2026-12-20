import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";
import { ipRateLimitKey } from "./client-ip";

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

/** The public forms with a per-IP budget, and their share of AUTH_ATTEMPTS_PER_IP_PER_HOUR. */
export const AUTH_FORM_LIMITS = {
  "sign-in": 1,
  "sign-up": 1 / 3,
  "password-reset": 1 / 3,
} as const;
export type AuthForm = keyof typeof AUTH_FORM_LIMITS;

/** Per-hour allowance for one public form, from the configured sign-in budget. */
export function authFormLimit(form: AuthForm, perIpPerHour: number): number {
  return Math.max(1, Math.floor(perIpPerHour * AUTH_FORM_LIMITS[form]));
}

/**
 * Counts one submission of a public form against the client's IP. Without a
 * proxy-provided IP every visitor would share one bucket, so the limit is
 * skipped (Supabase Auth's own limits still apply) and the case is logged.
 */
export async function allowPublicForm(
  form: AuthForm,
  ip: string,
  perIpPerHour: number,
): Promise<boolean> {
  if (ip === "unknown") {
    logger.warn("rate_limit.client_ip_unknown", { form });
    return true;
  }
  return hitRateLimit(ipRateLimitKey(`auth-${form}`, ip), 3600, authFormLimit(form, perIpPerHour));
}
