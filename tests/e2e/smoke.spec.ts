import { expect, test } from "@playwright/test";

test("home page renders the landing page and has no horizontal overflow", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "LeadPilot AI home" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Turn every lead into an opportunity.",
  );
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
});
