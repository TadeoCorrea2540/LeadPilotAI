import { expect, test } from "@playwright/test";
import { deleteDemoWorkspaces, enterDemo } from "./support";

const workspaces: string[] = [];
test.afterAll(() => deleteDemoWorkspaces(workspaces));

test("draft, approve, edit (revokes approval), re-approve and send — visibly simulated", async ({
  page,
}) => {
  workspaces.push(await enterDemo(page));

  // A fresh lead, without qualification, so it has no drafts yet.
  await page.goto("/app/leads/new");
  await page.getByLabel("Full name").fill("Tomás Oyelaran");
  await page.getByLabel("Email").fill("tomas@quayside.example");
  await page.getByLabel("Company name").fill("Quayside Logistics");
  await page.getByLabel("Message").fill("Our reps answer web leads a day late. Can you help?");
  await page.getByLabel("Qualify with AI after saving").uncheck();
  await page.getByRole("button", { name: "Create lead" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tomás Oyelaran");

  const emails = page.getByTestId("emails");
  await expect(emails.getByText("No email drafts yet.")).toBeVisible();
  await emails.getByRole("button", { name: "Draft email" }).click();
  const draftLink = emails.getByRole("link", { name: /next steps for Quayside Logistics/ });
  await expect(draftLink).toBeVisible({ timeout: 20_000 });
  await expect(emails.getByText("Pending approval")).toBeVisible();
  await draftLink.click();

  // Email Center: names filled in by the app, the draft labeled as simulated.
  const panel = page.locator("[data-draft-id]");
  const subject = panel.getByLabel("Subject");
  await expect(subject).toHaveValue(/next steps for Quayside Logistics/);
  await expect(panel.getByLabel("Body")).toHaveValue(/^Hi Tomás,/);
  await expect(panel.getByText("Simulated draft")).toBeVisible();
  await expect(page.getByText("Delivery: simulated")).toBeVisible();

  await panel.getByRole("button", { name: "Approve" }).click();
  await expect(panel.getByText(/Version 1 approved by You/)).toBeVisible();

  // Editing an approved draft needs confirmation and revokes the approval.
  await subject.fill("Faster replies for Quayside Logistics");
  await expect(panel.getByRole("button", { name: "Send" })).toHaveCount(0);
  await panel.getByRole("button", { name: "Save changes" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("revokes the approval");
  await confirm.getByRole("button", { name: "Save new version" }).click();
  await expect(panel.getByText("Version 2", { exact: true })).toBeVisible();
  await expect(panel.getByText("Pending approval", { exact: true })).toBeVisible();
  await expect(panel.getByText("Draft edited after approval")).toBeVisible();

  await panel.getByRole("button", { name: "Approve" }).click();
  await panel.getByRole("button", { name: "Send" }).click();
  const send = page.getByRole("alertdialog");
  await expect(send).toContainText("tomas@quayside.example");
  await expect(send).toContainText("Delivery is simulated here");
  await send.getByRole("button", { name: "Send (simulated)" }).click();

  // Never shown as plainly "Sent".
  await expect(panel.getByText(/Simulated send recorded/)).toBeVisible({ timeout: 20_000 });
  await expect(panel.getByText("Nothing was transmitted", { exact: false })).toBeVisible();
  await expect(panel.getByText("Sent (simulated)", { exact: true })).toBeVisible();
  await expect(panel.getByText("Send · Sent (simulated) · v2")).toBeVisible();
  await expect(panel.getByLabel("Subject")).toHaveCount(0);

  // The lead moved to Contacted.
  await panel.getByRole("link", { name: "Tomás Oyelaran" }).click();
  await expect(page.getByText("Contacted", { exact: true }).first()).toBeVisible();
  await expect(page.getByTestId("emails").getByText("Sent (simulated)")).toBeVisible();
});
