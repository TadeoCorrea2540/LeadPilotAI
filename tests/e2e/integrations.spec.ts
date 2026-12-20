import { expect, test } from "@playwright/test";
import { deleteDemoWorkspaces, enterDemo } from "./support";

const workspaces: string[] = [];
test.afterAll(() => deleteDemoWorkspaces(workspaces));

test("integration center: demo mode everywhere, a simulated test, never Connected", async ({
  page,
}) => {
  workspaces.push(await enterDemo(page));
  await page.goto("/app/integrations");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Integrations");

  const cards = page.locator("[data-integration]");
  await expect(cards).toHaveCount(5);
  for (const name of ["AI provider (Claude)", "Gmail", "Google Calendar", "HubSpot", "n8n"])
    await expect(cards.getByText(name, { exact: true })).toBeVisible();
  await expect(page.getByTestId("integration-state").filter({ hasText: "Demo mode" })).toHaveCount(
    5,
  );
  await expect(page.getByText("Connected", { exact: true })).toHaveCount(0);

  // Every card links its setup guide.
  await expect(page.getByRole("link", { name: /Setup guide/ })).toHaveCount(5);

  const hubspot = page.locator('[data-integration="hubspot"]');
  await expect(hubspot.getByText("Never")).toBeVisible();
  await hubspot.getByRole("button", { name: "Test connection: HubSpot" }).click();
  await expect(hubspot.getByText("just now")).toBeVisible({ timeout: 20_000 });
  await expect(hubspot.getByTestId("integration-state")).toHaveText("Demo mode");
  await expect(page.getByText("Connected", { exact: true })).toHaveCount(0);

  // The test shows up in the audit trail.
  await page.goto("/app/activity?kind=audit");
  const list = page.getByTestId("activity-list");
  await expect(list.locator('[data-action="integration.tested"]')).toHaveCount(1);
  await expect(list.locator('[data-action="integration.test_requested"]')).toContainText(
    "You requested a connection test",
  );
});

test("activity log: runs and audit entries, filters in the URL", async ({ page }) => {
  workspaces.push(await enterDemo(page));
  await page.goto("/app/activity");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Activity Logs");
  const list = page.getByTestId("activity-list");
  await expect(list.locator('[data-kind="run"]').first()).toBeVisible();
  // Demo runs are labeled simulated.
  await expect(list.locator('[data-kind="run"]').first().getByText("Simulated")).toBeVisible();

  await page.getByRole("link", { name: "Workflow runs" }).click();
  await expect(page).toHaveURL(/kind=runs/);
  await expect(list.locator('[data-kind="audit"]')).toHaveCount(0);

  // A run links to its timeline.
  await list.locator('[data-kind="run"] a[href*="?run="]').first().click();
  await expect(page).toHaveURL(/\/app\/workflows\/[a-z_]+\?run=/);

  // Export downloads a CSV of what is shown.
  await page.goto("/app/activity?days=90");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^leadpilot-activity-\d{4}-\d{2}-\d{2}\.csv$/);
  await expect(page.getByText(/Exported \d+ entr/)).toBeVisible();
});
