/**
 * Writes the local Supabase URL and keys (from `supabase status`) into
 * .env.local, keeping every other line (e.g. your own API keys) untouched.
 * Local-stack keys only; never point this at a hosted project.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const status = JSON.parse(
  execFileSync("npx", ["supabase", "status", "-o", "json"], { encoding: "utf8" }),
) as Record<string, string>;

const values: Record<string, string | undefined> = {
  NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY,
  SUPABASE_SECRET_KEY: status.SECRET_KEY,
};
for (const [k, v] of Object.entries(values)) {
  if (!v) throw new Error(`supabase status did not report ${k}; is the stack running?`);
  if (k === "NEXT_PUBLIC_SUPABASE_URL" && !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(v)) {
    throw new Error(`Refusing to write a non-local Supabase URL: ${v}`);
  }
}

const path = ".env.local";
const lines = existsSync(path) ? readFileSync(path, "utf8").split("\n") : [];
const seen = new Set<string>();
const out = lines.map((line) => {
  const key = line.match(/^([A-Z0-9_]+)=/)?.[1];
  if (key && key in values) {
    seen.add(key);
    return `${key}=${values[key]}`;
  }
  return line;
});
const missing = Object.keys(values).filter((k) => !seen.has(k));
if (missing.length) {
  if (out.length && out.at(-1) !== "") out.push("");
  out.push(
    "# Local Supabase (written by npm run db:env)",
    ...missing.map((k) => `${k}=${values[k]}`),
    "",
  );
}
writeFileSync(path, out.join("\n"));
console.log(`Updated ${path}: ${Object.keys(values).join(", ")}`);
