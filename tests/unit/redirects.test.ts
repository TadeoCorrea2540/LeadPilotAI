import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/auth/redirects";

describe("safeNextPath", () => {
  it.each([
    ["/app/leads?stage=new", "/app/leads?stage=new"],
    ["/app#x", "/app#x"],
    ["/onboarding", "/onboarding"],
  ])("keeps same-origin path %s", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });

  it.each([
    null,
    "",
    "https://evil.example/app",
    "//evil.example",
    "/\\evil.example",
    "javascript:alert(1)",
    "app",
    "/\napp",
  ])("falls back for %j", (input) => {
    expect(safeNextPath(input)).toBe("/app");
  });
});
