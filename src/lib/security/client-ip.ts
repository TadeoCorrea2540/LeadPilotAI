import { createHash } from "node:crypto";

/**
 * Best-effort client IP from proxy headers. On Vercel `x-forwarded-for` is set
 * by the platform; elsewhere it may be spoofable, so use it only for coarse
 * rate limiting, never for authorization.
 */
export function clientIpFromHeaders(headers: Pick<Headers, "get">): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || headers.get("x-real-ip")?.trim();
  return ip && ip.length <= 64 ? ip : "unknown";
}

/** Rate-limit key that does not store the raw IP address. */
export function ipRateLimitKey(scope: string, ip: string): string {
  const digest = createHash("sha256").update(ip).digest("hex").slice(0, 32);
  return `${scope}:ip:${digest}`;
}
