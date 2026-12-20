import { expect, test } from "@playwright/test";
import { deleteDemoWorkspaces, enterDemo } from "./support";

const workspaces: string[] = [];
test.afterAll(() => deleteDemoWorkspaces(workspaces));

test("checks the sample inbox once: inquiries become leads, a second check adds nothing", async ({
  page,
}) => {
  workspaces.push(await enterDemo(page));
  await page.goto("/app/leads");
  await page.getByRole("link", { name: "Import" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Import leads");
  await expect(page.getByText("Simulated · sample inbox")).toBeVisible();
  await expect(page.getByText(/never a real mailbox/)).toBeVisible();
  await expect(page.getByText("No messages read yet")).toBeVisible();

  await page.getByRole("button", { name: "Check inbox" }).click();
  const list = page.getByTestId("inbound-messages");
  await expect(list.getByRole("listitem")).toHaveCount(6, { timeout: 20_000 });
  await expect(list.getByText("New lead")).toHaveCount(3);
  await expect(list.getByText("Duplicate")).toHaveCount(1);
  await expect(list.getByText("Not a lead")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Check inbox" })).toBeEnabled({ timeout: 20_000 });

  // Same messages again: nothing new.
  await page.getByRole("button", { name: "Check inbox" }).click();
  await expect(page.getByRole("button", { name: "Check inbox" })).toBeEnabled({ timeout: 20_000 });
  await page.reload();
  await expect(list.getByRole("listitem")).toHaveCount(6);

  // The new lead came from Gmail with the sender's details.
  await list
    .getByRole("listitem")
    .filter({ hasText: "Hannah Okoye" })
    .getByRole("link", { name: "View lead" })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hannah Okoye");
  await expect(page.getByText("Head of Sales Operations").first()).toBeVisible();
});

test("CSV import: invalid rows are shown and skipped, re-importing creates nothing", async ({
  page,
}) => {
  workspaces.push(await enterDemo(page));
  await page.goto("/app/leads/import?source=csv");
  const tag = Date.now().toString(36);
  const csv = [
    "Name,Email,Company,Urgency",
    `Ana Ruiz,ana-${tag}@ruiz.example,Ruiz Co,high`,
    `Ben Ito,ben-${tag}@ito.example,,`,
    "No Email,,Nowhere,",
    `Cy Ng,cy-${tag}@ng.example,,someday`,
    `Ana Again,ana-${tag}@ruiz.example,,`,
  ].join("\n");
  const file = { name: "leads.csv", mimeType: "text/csv", buffer: Buffer.from(csv) };

  await expect(page.getByTestId("csv-file")).toBeEnabled();
  await page.getByTestId("csv-file").setInputFiles(file);
  const preview = page.getByTestId("csv-preview");
  await expect(preview.getByText("5 rows · 2 ready · 2 invalid · 1 duplicate")).toBeVisible();
  await expect(preview.locator('tr[data-status="invalid"]')).toHaveCount(2);
  await expect(preview.getByText("Urgency must be low, medium, high or unknown.")).toBeVisible();
  await expect(preview.getByText("Same email as an earlier row.")).toBeVisible();

  await page.getByRole("button", { name: "Import 2 leads" }).click();
  const result = page.getByTestId("csv-result");
  await expect(result.getByText("Imported 2 leads.")).toBeVisible();
  await expect(result.getByText(/2 invalid rows skipped/)).toBeVisible();

  // Same file again: every valid row is already a lead.
  await result.getByRole("button", { name: "Import another file" }).click();
  await expect(page.getByTestId("csv-file")).toBeEnabled();
  await page.getByTestId("csv-file").setInputFiles(file);
  await expect(preview.locator('tr[data-status="existing"]')).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Nothing to import" })).toBeDisabled();

  await page.goto(`/app/leads?q=${tag}`);
  await expect(page.getByRole("link", { name: "Ana Ruiz" })).toBeVisible();
});
