/**
 * Security headers for every response (next.config.ts). No imports: the config
 * file loads this outside the app's module graph.
 *
 * Scripts keep 'unsafe-inline'. Pages are prerendered (Cache Components), so
 * Next.js writes its inline bootstrap scripts at build time, when there is no
 * request to take a nonce from. The policy still stops scripts from other
 * origins, data sent to other origins, framing, plugins, and base or form
 * hijacking. Injected markup is prevented at the source: React escapes all
 * text and no user content is rendered as HTML.
 */
type HeaderOptions = {
  dev: boolean;
  https: boolean;
  /** The hosted lead form (/forms/…) is made to be framed by any site; nothing else is. */
  frameable?: boolean;
};

export function contentSecurityPolicy({ dev, https, frameable = false }: HeaderOptions): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // React needs eval in development only, to rebuild server error stacks.
    "script-src": ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : [])],
    // Style attributes: chart and diagram positions, toasts.
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:"],
    "font-src": ["'self'"],
    // The browser only talks to this app: Supabase and every provider are called on the server.
    "connect-src": ["'self'", ...(dev ? ["ws:"] : [])],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-src": ["'none'"],
    "frame-ancestors": [frameable ? "*" : "'none'"],
    ...(https ? { "upgrade-insecure-requests": [] } : {}),
  };
  return Object.entries(directives)
    .map(([name, values]) => [name, ...values].join(" "))
    .join("; ");
}

export function securityHeaders(options: HeaderOptions) {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(options) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    // Browsers without frame-ancestors. Framable pages leave it out: it has no "anyone" value.
    ...(options.frameable ? [] : [{ key: "X-Frame-Options", value: "DENY" }]),
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    // One year, this host only: subdomains and preload are the domain owner's decision.
    ...(options.https ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }] : []),
  ];
}
