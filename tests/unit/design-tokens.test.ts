import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * WCAG 2.x contrast checks for the semantic color tokens in globals.css,
 * in both themes. Text pairs need 4.5:1, UI shapes (buttons, focus rings,
 * chart marks) need 3:1.
 */

const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`selector ${selector} not found`);
  const body = css.slice(start, css.indexOf("\n}", start));
  const vars: Record<string, string> = {};
  for (const m of body.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6,8})\s*;/gi)) {
    vars[m[1]!] = m[2]!.toLowerCase();
  }
  return vars;
}

const themes = { light: block(":root"), dark: block(".dark") };

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const SURFACES = ["background", "card", "popover"];
const STATUSES = ["success", "warning", "danger", "info", "ai"];

const textPairs: Array<[string, string]> = [
  ...SURFACES.map((s) => ["foreground", s] as [string, string]),
  ...[...SURFACES, "muted"].map((s) => ["muted-foreground", s] as [string, string]),
  ["card-foreground", "card"],
  ["popover-foreground", "popover"],
  ["secondary-foreground", "secondary"],
  ["accent-foreground", "accent"],
  ["primary-foreground", "primary"],
  ["primary-foreground", "primary-hover"],
  ["primary-strong", "background"],
  ["primary-strong", "card"],
  ["primary-strong", "primary-subtle"],
  ["destructive", "background"],
  ["destructive", "card"],
  ["sidebar-foreground", "sidebar"],
  ["sidebar-accent-foreground", "sidebar-accent"],
  ["sidebar-primary-foreground", "sidebar-primary"],
  ...STATUSES.flatMap((s) =>
    ["background", "card", `${s}-subtle`].map((bg) => [`${s}-strong`, bg] as [string, string]),
  ),
];

const uiPairs: Array<[string, string]> = [
  ["primary", "background"],
  ["primary", "card"],
  ["ring", "background"],
  ["ring", "card"],
  ...[1, 2, 3, 4, 5].map((n) => [`chart-${n}`, "card"] as [string, string]),
];

describe.each(Object.entries(themes))("%s theme tokens", (_name, vars) => {
  it("defines every token as a hex value", () => {
    expect(Object.keys(vars).length).toBeGreaterThan(40);
  });

  it.each(textPairs)("text %s on %s meets 4.5:1", (fg, bg) => {
    expect(vars[fg], `missing --${fg}`).toBeDefined();
    expect(vars[bg], `missing --${bg}`).toBeDefined();
    expect(contrast(vars[fg]!, vars[bg]!)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(uiPairs)("UI %s on %s meets 3:1", (fg, bg) => {
    expect(contrast(vars[fg]!, vars[bg]!)).toBeGreaterThanOrEqual(3);
  });
});

describe("theme parity", () => {
  it("light and dark define the same tokens", () => {
    const light = Object.keys(themes.light).sort();
    const dark = Object.keys(themes.dark).sort();
    expect(dark).toEqual(light);
  });
});
