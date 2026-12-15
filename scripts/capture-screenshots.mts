/**
 * Full-page screenshots of app routes at the QA viewports, in light and dark.
 * Used for visual review (TASKS.md M20) and portfolio material (M22).
 *
 *   npm run screenshots -- [--base http://localhost:3000] [--out <dir>] [--only 1440] /route ...
 *
 * Output: <out>/<route-slug>/<viewport>-<theme>.png   (default out: screenshots/)
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const VIEWPORTS = [
  { name: "1440", width: 1440, height: 900 },
  { name: "1920", width: 1920, height: 1080 },
  { name: "768", width: 768, height: 1024 },
  { name: "390", width: 390, height: 844 },
];
const THEMES = ["light", "dark"] as const;

function arg(flag: string, fallback: string): string {
  const i = process.argv.indexOf(flag);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
}

const base = arg("--base", "http://localhost:3000");
const outDir = arg("--out", "screenshots");
const only = arg("--only", "");
const routes = process.argv
  .slice(2)
  .filter((a, i, all) => !a.startsWith("--") && !all[i - 1]?.startsWith("--"));
if (routes.length === 0) routes.push("/");

const browser = await chromium.launch();
try {
  for (const route of routes) {
    const slug = route === "/" ? "home" : route.replace(/^\//, "").replace(/\//g, "_");
    mkdirSync(join(outDir, slug), { recursive: true });
    for (const vp of VIEWPORTS.filter((v) => !only || only.split(",").includes(v.name))) {
      for (const theme of THEMES) {
        const context = await browser.newContext({
          viewport: { width: vp.width, height: vp.height },
          deviceScaleFactor: 1,
          colorScheme: theme,
          reducedMotion: "reduce",
        });
        await context.addInitScript((t) => localStorage.setItem("lp-theme", t), theme);
        const page = await context.newPage();
        await page.goto(base + route, { waitUntil: "networkidle" });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        const file = join(outDir, slug, `${vp.name}-${theme}.png`);
        await page.screenshot({ path: file, fullPage: true });
        console.log(`${file}${overflow > 0 ? `  ⚠ horizontal overflow ${overflow}px` : ""}`);
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
}
