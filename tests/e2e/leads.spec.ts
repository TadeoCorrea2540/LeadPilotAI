import { expect, test } from "@playwright/test";
import { deleteDemoWorkspaces, enterDemo } from "./support";

const workspaces: string[] = [];
test.afterAll(() => deleteDemoWorkspaces(workspaces));

test("create a lead, qualify it with the simulated provider, override the score", async ({
  page,
}) => {
  workspaces.push(await enterDemo(page));

  await page.goto("/app/leads");
  await expect(page.getByRole("table")).toBeVisible();
  await page.getByRole("link", { name: "New lead" }).click();

  await page.getByLabel("Full name").fill("Priya Natarajan");
  await page.getByLabel("Email").fill(" Priya.Natarajan@Harborline.example ");
  await page.getByLabel("Job title").fill("VP of Sales");
  await page.getByLabel("Company name").fill("Harborline Freight");
  await page
    .getByLabel("Message")
    .fill("We keep missing follow-ups. Could we see a demo and pricing this quarter?");
  await page.getByLabel("Stated budget").fill("$2,000/month");
  await expect(page.getByLabel("Qualify with AI after saving")).toBeChecked();
  await page.getByRole("button", { name: "Create lead" }).click();

  // Detail page: normalized email, then the simulated assessment arrives.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Priya Natarajan");
  await expect(page.getByText("priya.natarajan@harborline.example").first()).toBeVisible();
  const card = page.getByTestId("qualification");
  await expect(card).toBeVisible({ timeout: 20_000 });
  await expect(card.getByText("Simulated", { exact: true })).toBeVisible();
  await expect(card.getByText("Purchase intent")).toBeVisible();
  await expect(card.getByText(/total computed by the app/)).toBeVisible();

  // The run is recorded step by step, and the usage row is labeled.
  await expect(page.getByText("Research & qualification")).toBeVisible();
  await expect(page.getByText("Save assessment")).toBeVisible();
  await expect(page.getByText(/\$0\.00/)).toBeVisible();

  // Override: needs a reason, keeps the AI score in history.
  await card.getByRole("button", { name: "Override score" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("New score (0–100)").fill("91");
  await dialog.getByLabel("Reason").fill("Spoke by phone: budget approved for Q1.");
  await dialog.getByRole("button", { name: "Save override" }).click();
  await expect(page.getByText("Score overridden.", { exact: false })).toBeVisible();
  await expect(card.getByText("Score (overridden)")).toBeVisible();
  await expect(page.getByText("Score overridden to 91")).toBeVisible();

  // The table reflects it.
  await page.goto("/app/leads");
  await page.getByPlaceholder("Search name, email or company").fill("harborline");
  const row = page.getByRole("row", { name: /Priya Natarajan/ });
  await expect(row).toContainText("91");
  await expect(row).toContainText("Hot");
});

test("duplicate email is caught before a second lead is created", async ({ page }) => {
  workspaces.push(await enterDemo(page));
  await page.goto("/app/leads");
  const email = (await page.getByRole("row").nth(1).getByText(/@/).textContent())!.trim();

  await page.goto("/app/leads/new");
  await page.getByLabel("Full name").fill("Someone Else");
  await page.getByLabel("Email").fill(email.toUpperCase());
  await page.getByLabel("Qualify with AI after saving").uncheck();
  await page.getByRole("button", { name: "Create lead" }).click();
  await expect(page.getByText("An active lead with this email already exists.")).toBeVisible();
  await page.getByRole("link", { name: "Open the existing lead" }).click();
  await expect(page.getByText(email).first()).toBeVisible();
});
