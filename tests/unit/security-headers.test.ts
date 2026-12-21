import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, securityHeaders } from "@/lib/security/headers";

const directive = (policy: string, name: string) =>
  policy
    .split("; ")
    .find((d) => d === name || d.startsWith(`${name} `))
    ?.split(" ")
    .slice(1);

describe("security headers", () => {
  const production = contentSecurityPolicy({ dev: false, https: true });

  it("only lets the page load and call its own origin", () => {
    expect(directive(production, "default-src")).toEqual(["'self'"]);
    expect(directive(production, "connect-src")).toEqual(["'self'"]);
    expect(directive(production, "script-src")).toEqual(["'self'", "'unsafe-inline'"]);
    expect(production).not.toMatch(/https?:|\*/);
  });

  it("refuses framing, plugins and foreign form targets", () => {
    expect(directive(production, "frame-ancestors")).toEqual(["'none'"]);
    expect(directive(production, "object-src")).toEqual(["'none'"]);
    expect(directive(production, "form-action")).toEqual(["'self'"]);
    expect(directive(production, "base-uri")).toEqual(["'self'"]);
  });

  it("allows eval and websockets in development only", () => {
    const dev = contentSecurityPolicy({ dev: true, https: false });
    expect(directive(dev, "script-src")).toContain("'unsafe-eval'");
    expect(directive(dev, "connect-src")).toContain("ws:");
    expect(production).not.toContain("unsafe-eval");
    expect(production).not.toContain("ws:");
  });

  it("forces https only where the site is served over https", () => {
    const names = (https: boolean) => securityHeaders({ dev: false, https }).map((h) => h.key);
    expect(names(true)).toContain("Strict-Transport-Security");
    expect(names(false)).not.toContain("Strict-Transport-Security");
    expect(directive(production, "upgrade-insecure-requests")).toEqual([]);
    expect(contentSecurityPolicy({ dev: false, https: false })).not.toContain("upgrade-insecure");
  });

  it("lets other sites frame the hosted lead form, and nothing else", () => {
    const form = contentSecurityPolicy({ dev: false, https: true, frameable: true });
    expect(directive(form, "frame-ancestors")).toEqual(["*"]);
    expect(directive(form, "connect-src")).toEqual(["'self'"]);
    expect(directive(form, "form-action")).toEqual(["'self'"]);
    const keys = (frameable: boolean) =>
      securityHeaders({ dev: false, https: true, frameable }).map((h) => h.key);
    expect(keys(false)).toContain("X-Frame-Options");
    expect(keys(true)).not.toContain("X-Frame-Options");
  });
});
