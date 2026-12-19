import { expect, test } from "@playwright/test";
import { deleteDemoWorkspaces, enterDemo } from "./support";

const workspaces: string[] = [];
test.afterAll(() => deleteDemoWorkspaces(workspaces));

test("sync a lead to HubSpot from its page: simulated in the demo and labeled so", async ({
  page,
}) => {
  workspaces.push(await enterDemo(page));
  await page.goto("/app/leads?q=Moreira");
  await page.getByRole("link", { name: "Inês Moreira" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Inês Moreira");

  const card = page.getByTestId("crm-card");
  await expect(card.getByText(/Simulated in the demo: nothing is sent to HubSpot\./)).toBeVisible();
  await card.getByRole("button", { name: /Sync to HubSpot|Sync again/ }).click();

  // Never shown as a real sync: the badge and the contact id both say simulated.
  await expect(card.getByText("Simulated sync")).toBeVisible();
  await expect(card.getByText(/Simulated contact sim-contact-[0-9a-f]{10}/)).toBeVisible();
  await expect(card.getByText("Synced", { exact: true })).toHaveCount(0);
  await expect(card.getByRole("button", { name: "Sync again" })).toBeEnabled();

  // The run is recorded as workflow C, step by step.
  await page.goto("/app/workflows/crm_sync");
  await expect(page.getByText("Runs in the app", { exact: true })).toBeVisible();
  await expect(
    page
      .getByRole("list", { name: "Runs" })
      .getByRole("link")
      .filter({ hasText: "Inês Moreira" })
      .first(),
  ).toBeVisible();
});
