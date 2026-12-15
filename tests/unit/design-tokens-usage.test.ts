import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Components must use semantic tokens only (CLAUDE.md "UI rules"):
 * no raw hex colors and no Tailwind palette classes like `bg-blue-600`.
 * Hex values are allowed only where CSS variables cannot be used.
 */

const ALLOWED_HEX_FILES = new Set(["src/lib/design/brand-colors.ts"]);

const PALETTE =
  "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const PALETTE_CLASS = new RegExp(
  `\\b(?:bg|text|border|ring|ring-offset|fill|stroke|from|to|via|outline|shadow|divide|placeholder|decoration|caret|accent)-(?:(?:${PALETTE})-\\d{2,3}|black|white)(?:\\/\\d+)?\\b`,
  "g",
);
const HEX = /#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3}(?:[0-9a-fA-F]{2})?)?\b/g;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const files = walk(join(process.cwd(), "src")).map((f) => relative(process.cwd(), f));

describe("design token usage", () => {
  it("detects violations (self-test)", () => {
    expect("bg-blue-600 text-white border-zinc-200/50".match(PALETTE_CLASS)).toHaveLength(3);
    expect("bg-primary text-muted-foreground bg-chart-1".match(PALETTE_CLASS)).toBeNull();
    expect('fill="#2563EB" color: #fff'.match(HEX)).toHaveLength(2);
  });

  it("no Tailwind palette classes in source", () => {
    const violations = files.flatMap((f) =>
      [...readFileSync(f, "utf8").matchAll(PALETTE_CLASS)].map((m) => `${f}: ${m[0]}`),
    );
    expect(violations).toEqual([]);
  });

  it("no raw hex colors outside the allowlist", () => {
    const violations = files
      .filter((f) => !ALLOWED_HEX_FILES.has(f))
      .flatMap((f) => [...readFileSync(f, "utf8").matchAll(HEX)].map((m) => `${f}: ${m[0]}`));
    expect(violations).toEqual([]);
  });
});
