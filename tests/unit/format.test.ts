import { describe, expect, it } from "vitest";
import { initialsOf } from "@/lib/format/initials";
import { formatTimeAgo, formatTimeLeft } from "@/lib/format/time";

const NOW = new Date("2026-12-15T12:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);

describe("formatTimeAgo", () => {
  it("uses compact units", () => {
    expect(formatTimeAgo(ago(10_000), NOW)).toBe("just now");
    expect(formatTimeAgo(ago(5 * 60_000), NOW)).toBe("5m ago");
    expect(formatTimeAgo(ago(3 * 3600_000), NOW)).toBe("3h ago");
    expect(formatTimeAgo(ago(2 * 86_400_000), NOW)).toBe("2d ago");
    expect(formatTimeAgo("2026-11-01T08:00:00Z", NOW)).toBe("Nov 1");
  });
});

describe("formatTimeLeft", () => {
  it("rounds up and reports expiry", () => {
    expect(formatTimeLeft(new Date(NOW.getTime() + 23.2 * 3600_000), NOW)).toBe("24 h");
    expect(formatTimeLeft(new Date(NOW.getTime() + 61_000), NOW)).toBe("2 min");
    expect(formatTimeLeft(ago(1), NOW)).toBe("expired");
  });
});

describe("initialsOf", () => {
  it("takes up to two initials", () => {
    expect(initialsOf("Dana Ortiz")).toBe("DO");
    expect(initialsOf("Demo visitor")).toBe("DV");
    expect(initialsOf("ana.lopez@example.com")).toBe("AL");
    expect(initialsOf("Prince")).toBe("P");
    expect(initialsOf("")).toBe("?");
    expect(initialsOf(null)).toBe("?");
  });
});
