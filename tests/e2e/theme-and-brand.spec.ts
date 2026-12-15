import { expect, test } from "@playwright/test";

test.describe("theme", () => {
  test("applies a saved dark theme before paint without hydration errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.addInitScript(() => localStorage.setItem("lp-theme", "dark"));
    await page.goto("/");
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    expect(errors).toEqual([]);
  });

  test("follows the system preference when no theme is saved", async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: "dark" });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await context.close();
  });

  test("defaults to light", async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: "light" });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
    await context.close();
  });
});

test("serves the favicon and app icons", async ({ request }) => {
  for (const path of [
    "/favicon.ico",
    "/icon.svg",
    "/apple-icon.png",
    "/brand/leadpilot-icon.svg",
  ]) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(200);
  }
});

test("hides dev pages in production builds", async ({ request }) => {
  const res = await request.get("/dev/kitchen-sink");
  expect(res.status()).toBe(404);
});
