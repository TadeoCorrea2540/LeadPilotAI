import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { SERVER_ONLY_ENV_KEYS } from "@/lib/env/schema";

/**
 * Guards against leaking server secrets into browser bundles:
 * client modules ("use client") must not import server-only modules or read
 * server-only environment variables.
 */

const SRC = join(process.cwd(), "src");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

function isClientModule(source: string): boolean {
  const firstStatement = source.replace(/^\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*/g, "").trimStart();
  return /^["']use client["']/.test(firstStatement);
}

const FORBIDDEN_IMPORTS = [
  "@/lib/env/server",
  "@/lib/supabase/admin",
  "@/lib/supabase/server",
  "@/lib/ai/",
  "@/lib/integrations/",
  "@/services/",
  "@/repositories/",
];

const clientFiles = walk(SRC).filter((f) => isClientModule(readFileSync(f, "utf8")));

describe("client module boundary", () => {
  it("detects client modules correctly", () => {
    expect(isClientModule('"use client";\nexport {}')).toBe(true);
    expect(isClientModule("// note\n'use client'\n")).toBe(true);
    expect(isClientModule('import x from "y";\n"use client"')).toBe(false);
  });

  it("no client module imports server-only code", () => {
    const violations = clientFiles.flatMap((file) => {
      const source = readFileSync(file, "utf8");
      return FORBIDDEN_IMPORTS.filter(
        (p) => source.includes(`"${p}`) || source.includes(`'${p}`),
      ).map((p) => `${relative(process.cwd(), file)} imports ${p}`);
    });
    expect(violations).toEqual([]);
  });

  it("no client module reads server-only environment variables", () => {
    const violations = clientFiles.flatMap((file) => {
      const source = readFileSync(file, "utf8");
      return SERVER_ONLY_ENV_KEYS.filter((k) => new RegExp(`\\b${k}\\b`).test(source)).map(
        (k) => `${relative(process.cwd(), file)} references ${k}`,
      );
    });
    expect(violations).toEqual([]);
  });
});
