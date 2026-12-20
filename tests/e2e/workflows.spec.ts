import { expect, test } from "@playwright/test";
import { deleteDemoWorkspaces, enterDemo } from "./support";

const workspaces: string[] = [];
test.afterAll(() => deleteDemoWorkspaces(workspaces));

test("workflow overview → diagram with per-step status → pick a run from history", async ({
  page,
}) => {
  workspaces.push(await enterDemo(page));

  await page.goto("/app/workflows");
  await expect(page.getByRole("heading", { level: 1, name: "Workflows" })).toBeVisible();
  await expect(page.getByText("Demo data")).toBeVisible();
  // Built workflows and planned ones say which they are; demo numbers come from sample runs.
  const ingestion = page.locator('a[data-workflow="lead_ingestion"]');
  await expect(ingestion.getByText("Runs in the app")).toBeVisible();
  await expect(ingestion.getByText("Simulated")).toBeVisible();
  const scheduling = page.locator('a[data-workflow="appointment_scheduling"]');
  await expect(scheduling.getByText("Runs in the app")).toBeVisible();
  const gmail = page.locator('a[data-workflow="gmail_ingestion"]');
  await expect(gmail.getByText("Runs in the app")).toBeVisible();
  const recovery = page.locator('a[data-workflow="error_recovery"]');
  await expect(recovery.getByText("Runs in the app")).toBeVisible();

  await page.locator('a[data-workflow="email_generation"]').click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("D · Email draft generation");

  // Read-only diagram: every catalog step, the recorded ones with a status.
  const diagram = page.locator(".workflow-diagram");
  for (const step of ["draft_request", "load_context", "generate_draft", "save_draft"]) {
    await expect(diagram.locator(`[data-step="${step}"]`)).toBeVisible();
  }
  await expect(diagram.locator('[data-step="generate_draft"]')).toContainText("AI processing");
  await expect(diagram.locator('[data-step="save_draft"]').getByLabel("Succeeded")).toBeVisible();
  await expect(diagram.locator('[data-step="draft_request"]')).toContainText("Not timed per run");
  await expect(diagram.locator(".react-flow__node.draggable")).toHaveCount(0);
  await expect(page.getByText("Simulated run")).toBeVisible();

  // History → another run becomes the selected one.
  const runs = page.getByRole("list", { name: "Runs" }).getByRole("link");
  await expect(runs.first()).toHaveAttribute("aria-current", "true");
  const second = runs.nth(1);
  const href = await second.getAttribute("href");
  await second.click();
  await expect(page).toHaveURL(href!);
  await expect(second).toHaveAttribute("aria-current", "true");
  const detail = page.locator(`[data-run-id="${href!.split("run=")[1]}"]`);
  await expect(detail.getByRole("list", { name: "Steps in this run" })).toContainText(
    "Generate draft",
  );
  await expect(detail.getByText("fixture:email_draft")).toBeVisible();

  // The hand-off node links to the delivery workflow.
  await diagram.getByRole("link", { name: "Open Email delivery" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("D2 · Email delivery");
});

test("a failed run shows which step failed and why", async ({ page }) => {
  workspaces.push(await enterDemo(page));
  await page.goto("/app/workflows/crm_sync");
  const failed = page
    .getByRole("list", { name: "Runs" })
    .getByRole("link")
    .filter({ hasText: "Failed" });
  await failed.click();
  await expect(page.locator('[data-step="upsert_contact"]')).toContainText("Failed");
  await expect(page.getByText(/rate limit \(429\)/).first()).toBeVisible();
});
