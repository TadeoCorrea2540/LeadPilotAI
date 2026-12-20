import { expect, test } from "@playwright/test";
import { deleteDemoWorkspaces, enterDemo } from "./support";

const workspaces: string[] = [];
test.afterAll(() => deleteDemoWorkspaces(workspaces));

test("dashboard: KPIs, date ranges, chart tables and activity panels", async ({ page }) => {
  workspaces.push(await enterDemo(page));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Demo workspace");

  // Six KPIs, demo data labeled, 30 days by default.
  await expect(page.locator("[data-kpi]")).toHaveCount(6);
  await expect(page.locator("[data-range]")).toHaveAttribute("data-range", "30");
  await expect(page.getByText(/Demo data: fictional leads/)).toBeVisible();
  await expect(page.getByText(/simulated AI provider/).first()).toBeVisible();

  // Presets change every number on the page.
  const range = page.getByRole("group", { name: "Date range" });
  await range.getByRole("button", { name: "90 days" }).click();
  await expect(page).toHaveURL(/range=90/);
  await expect(page.locator('[data-kpi="leads"] [data-kpi-value]')).toHaveText("51");
  await expect(page.locator('[data-chart="qualification"]')).toContainText("51 leads received");

  // Each chart has a readable table.
  const sources = page.locator('[data-chart="sources"]');
  await sources.getByRole("button", { name: "Table" }).click();
  await expect(sources.getByRole("rowheader", { name: "Web form" })).toBeVisible();
  await sources.getByRole("button", { name: "Chart" }).click();
  await expect(sources.locator('[data-row="form"]')).toBeVisible();

  // Custom range through the popover.
  await range.getByRole("button", { name: "Custom" }).click();
  const dialog = page.getByRole("dialog");
  const today = await dialog.getByLabel("To").inputValue();
  await dialog.getByLabel("From").fill(today);
  await dialog.getByRole("button", { name: "Apply range" }).click();
  await expect(page).toHaveURL(new RegExp(`range=custom&from=${today}&to=${today}`));
  await expect(page.locator("[data-range]")).toHaveAttribute("data-range", "custom");

  // Activity: things waiting for a person, simulated integrations never "Connected".
  await expect(page.locator('[data-panel="pending"] [data-action]').first()).toBeVisible();
  const integrations = page.locator('[data-panel="integrations"]');
  await expect(integrations.getByText("Demo mode").first()).toBeVisible();
  await expect(integrations.getByText("Connected", { exact: true })).toHaveCount(0);
  await expect(page.locator('[data-panel="recommendations"]')).toContainText("Simulated AI");

  // A workflow run opens its diagram.
  await page.locator('[data-panel="workflow-activity"] a[href*="?run="]').first().click();
  await expect(page).toHaveURL(/\/app\/workflows\/[a-z_]+\?run=/);
});

test("an invalid custom range falls back to 30 days and says why", async ({ page }) => {
  workspaces.push(await enterDemo(page));
  await page.goto("/app?range=custom&from=2026-12-10&to=2026-12-01");
  await expect(page.getByRole("status").filter({ hasText: "start date is after" })).toBeVisible();
  await expect(page.locator("[data-range]")).toHaveAttribute("data-range", "30");
});
