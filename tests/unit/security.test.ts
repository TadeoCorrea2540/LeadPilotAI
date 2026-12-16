import { describe, expect, it } from "vitest";
import { isValidBearer } from "@/lib/security/bearer";
import { clientIpFromHeaders, ipRateLimitKey } from "@/lib/security/client-ip";
import { toAppError } from "@/lib/db/errors";

const SECRET = "s".repeat(40);

describe("isValidBearer", () => {
  it("accepts only the exact secret in Bearer form", () => {
    expect(isValidBearer(`Bearer ${SECRET}`, SECRET)).toBe(true);
    expect(isValidBearer(`Bearer ${SECRET}x`, SECRET)).toBe(false);
    expect(isValidBearer(`bearer ${SECRET}`, SECRET)).toBe(false);
    expect(isValidBearer(SECRET, SECRET)).toBe(false);
    expect(isValidBearer("Bearer ", SECRET)).toBe(false);
    expect(isValidBearer(null, SECRET)).toBe(false);
    expect(isValidBearer(`Bearer ${SECRET}`, "")).toBe(false);
  });
});

describe("clientIpFromHeaders", () => {
  it("prefers the first x-forwarded-for hop, then x-real-ip", () => {
    expect(clientIpFromHeaders(new Headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" }))).toBe(
      "203.0.113.9",
    );
    expect(clientIpFromHeaders(new Headers({ "x-real-ip": "198.51.100.4" }))).toBe("198.51.100.4");
    expect(clientIpFromHeaders(new Headers())).toBe("unknown");
    expect(clientIpFromHeaders(new Headers({ "x-forwarded-for": "x".repeat(100) }))).toBe(
      "unknown",
    );
  });
});

describe("ipRateLimitKey", () => {
  it("is stable, scoped, and never contains the raw IP", () => {
    const key = ipRateLimitKey("demo-start", "203.0.113.9");
    expect(key).toBe(ipRateLimitKey("demo-start", "203.0.113.9"));
    expect(key).not.toContain("203.0.113.9");
    expect(key).toMatch(/^demo-start:ip:[0-9a-f]{32}$/);
    expect(ipRateLimitKey("demo-start", "203.0.113.10")).not.toBe(key);
  });
});

describe("toAppError", () => {
  it("maps the database throttle code to rate_limited", () => {
    expect(toAppError({ code: "54000" }).kind).toBe("rate_limited");
  });
});
