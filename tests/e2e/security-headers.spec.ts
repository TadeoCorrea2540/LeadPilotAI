import { expect, test, type Page } from "@playwright/test";
import { deleteDemoWorkspaces, enterDemo } from "./support";

type Violation = { directive: string; blocked: string };

/** Collects what the browser blocks, from before the page's first script. */
async function watchPolicy(page: Page) {
  const violations: Violation[] = [];
  await page.exposeFunction("reportViolation", (v: Violation) => violations.push(v));
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) =>
      (window as unknown as { reportViolation: (v: Violation) => void }).reportViolation({
        directive: e.effectiveDirective,
        blocked: e.blockedURI,
      }),
    );
  });
  return violations;
}

test("every kind of response carries the security headers", async ({ request }) => {
  for (const path of ["/", "/sign-in", "/app", "/no-such-page", "/api/internal/cron/jobs"]) {
    const headers = (await request.get(path, { maxRedirects: 0 })).headers();
    expect(headers["content-security-policy"], path).toContain("frame-ancestors 'none'");
    expect(headers["content-security-policy"], path).not.toContain("unsafe-eval");
    expect(headers["x-content-type-options"], path).toBe("nosniff");
    expect(headers["referrer-policy"], path).toBe("strict-origin-when-cross-origin");
    expect(headers["x-powered-by"], path).toBeUndefined();
  }
});

test("the app works under its own policy", async ({ page }) => {
  test.setTimeout(90_000);
  const violations = await watchPolicy(page);
  await page.goto("/");
  const workspace = await enterDemo(page);
  try {
    await expect(page.locator("[data-chart=acquisition] svg.recharts-surface")).toBeVisible();
    for (const path of [
      "/app/leads",
      "/app/pipeline",
      "/app/agent",
      "/app/workflows/research_qualification",
      "/app/email",
      "/app/calendar",
      "/app/settings",
    ]) {
      await page.goto(path);
      await expect(page.locator("h1")).toBeVisible();
      await page.waitForLoadState("networkidle");
    }
    expect(violations).toEqual([]);
  } finally {
    await deleteDemoWorkspaces([workspace]);
  }
});

test("scripts, requests and frames from other origins are refused", async ({ page }) => {
  const violations = await watchPolicy(page);
  await page.goto("/");
  await page.evaluate(async () => {
    const script = document.createElement("script");
    script.src = "https://other-origin.example/x.js";
    document.body.append(script);
    const frame = document.createElement("iframe");
    frame.src = "https://other-origin.example/";
    document.body.append(frame);
    await fetch("https://other-origin.example/collect").catch(() => null);
  });
  await expect
    .poll(() => violations.map((v) => v.directive).sort())
    .toEqual(["connect-src", "frame-src", "script-src-elem"]);
});
