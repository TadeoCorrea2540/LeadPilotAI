import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { deleteDemoWorkspaces, enterDemo, openSection, weekdayAhead } from "./support";

const workspaces: string[] = [];
test.afterAll(() => deleteDemoWorkspaces(workspaces));

/** Every page of the journey fits its viewport and has one main heading. */
async function checkLayout(page: Page) {
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `horizontal overflow at ${page.url()}`).toBeLessThanOrEqual(0);
}

/**
 * The whole product in one visit (spec §26): the output of each step is the
 * input of the next, which the per-feature specs don't check.
 */
for (const theme of ["light", "dark"] as const) {
  test(`12-step demo journey (${theme})`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.emulateMedia({ colorScheme: theme });
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(e.message));

    const tag = randomUUID().slice(0, 6);
    const name = "Noor Haddad";
    const company = `Saltmarsh ${tag}`;

    await test.step("1. open the marketing website", async () => {
      await page.goto("/");
      await checkLayout(page);
    });

    await test.step("2. start a demo session", async () => {
      workspaces.push(await enterDemo(page));
      await page.evaluate((t) => localStorage.setItem("lp-theme", t), theme);
      await page.reload();
      await expect(page.locator("html")).toHaveClass(
        theme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/,
      );
      await expect(page.getByRole("region", { name: "Demo workspace" })).toBeVisible();
      await checkLayout(page);
    });

    await test.step("3. navigate through the application pages", async () => {
      for (const section of [
        "Pipeline",
        "AI Agent",
        "Workflows",
        "Email Center",
        "Calendar",
        "Integrations",
        "Activity Logs",
        "Settings",
        "Leads",
      ]) {
        await openSection(page, section);
        await checkLayout(page);
      }
    });

    await test.step("4. create a lead", async () => {
      await page.getByRole("link", { name: "New lead" }).click();
      await page.getByLabel("Full name").fill(name);
      await page.getByLabel("Email").fill(`noor.${tag}@saltmarsh.example`);
      await page.getByLabel("Job title").fill("Head of Sales");
      await page.getByLabel("Company name").fill(company);
      await page
        .getByLabel("Message")
        .fill("We lose web leads over weekends. Can we see pricing and a demo this month?");
      await page.getByLabel("Stated budget").fill("$1,500/month");
      await page.getByLabel("Qualify with AI after saving").uncheck();
      await page.getByRole("button", { name: "Create lead" }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
    });
    const leadUrl = new URL(page.url()).pathname;

    const assessment = page.getByTestId("qualification");
    await test.step("5. run AI qualification", async () => {
      await page.getByRole("button", { name: "Qualify with AI" }).click();
      await expect(assessment).toBeVisible({ timeout: 20_000 });
    });

    await test.step("6. inspect the assessment", async () => {
      await expect(assessment.getByText("Simulated", { exact: true })).toBeVisible();
      await expect(assessment.getByText("Purchase intent")).toBeVisible();
      await expect(assessment.getByText(/total computed by the app/)).toBeVisible();
      await checkLayout(page);
    });

    const panel = page.locator("[data-draft-id]");
    await test.step("7. review a personalized email", async () => {
      const emails = page.getByTestId("emails");
      const link = emails.getByRole("link", { name: new RegExp(company) });
      const ask = emails.getByRole("button", { name: "Draft email" });
      await expect(link.or(ask).first()).toBeVisible();
      if ((await link.count()) === 0) await ask.click();
      await expect(link).toBeVisible({ timeout: 20_000 });
      await link.click();
      await expect(panel.getByLabel("Body")).toHaveValue(/^Hi Noor,/);
      await expect(panel.getByRole("button", { name: "Send" })).toHaveCount(0);
      await checkLayout(page);
    });

    await test.step("8. approve the email", async () => {
      await panel.getByRole("button", { name: "Approve" }).click();
      await expect(panel.getByText(/Version 1 approved by You/)).toBeVisible();
    });

    await test.step("9. simulate delivery", async () => {
      await panel.getByRole("button", { name: "Send" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Send (simulated)" }).click();
      await expect(panel.getByText(/Simulated send recorded/)).toBeVisible({ timeout: 20_000 });
    });

    await test.step("10. schedule an appointment", async () => {
      await page.goto(leadUrl);
      const card = page.getByTestId("meetings-card");
      await card.getByRole("button", { name: "Schedule" }).click();
      const dialog = page.getByRole("dialog", { name: "Schedule a meeting" });
      await dialog.getByLabel("Date").fill(weekdayAhead(28));
      await dialog.getByLabel("Title").fill("Journey intro call");
      await dialog.getByRole("group", { name: "Free times" }).getByRole("button").first().click();
      await dialog.getByRole("button", { name: "Review" }).click();
      await page
        .getByRole("dialog", { name: "Confirm the meeting" })
        .getByRole("button", { name: "Book meeting" })
        .click();
      const meeting = card.getByRole("listitem").filter({ hasText: "Journey intro call" });
      await expect(meeting.getByText("Booked", { exact: true })).toBeVisible({ timeout: 15_000 });
    });

    await test.step("11. inspect the execution history", async () => {
      // Each action above left its own run, for this lead, labeled as simulated.
      for (const key of [
        "research_qualification",
        "email_generation",
        "email_delivery",
        "appointment_scheduling",
      ]) {
        await page.goto(`/app/workflows/${key}`);
        const run = page
          .getByRole("list", { name: "Runs" })
          .getByRole("link")
          .filter({ hasText: name })
          .first();
        await expect(run, key).toBeVisible();
        await expect(run).toContainText("Succeeded");
        await checkLayout(page);
      }
    });

    await test.step("12. reset the demo", async () => {
      await page.goto("/app");
      await page
        .getByRole("region", { name: "Demo workspace" })
        .getByRole("button", { name: "Reset demo" })
        .click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Reset demo" }).click();
      await expect(page.getByText("Demo data restored.")).toBeVisible();
      workspaces.push(
        (await page.locator("[data-workspace-id]").getAttribute("data-workspace-id"))!,
      );
      await page.goto(leadUrl);
      await expect(page.getByText("Page not found")).toBeVisible();
    });

    expect(problems).toEqual([]);
  });
}
