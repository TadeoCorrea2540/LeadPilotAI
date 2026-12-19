import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { isDesktop } from "./support";

test.describe("landing page", () => {
  test("hero, sections, disclosure and no horizontal overflow", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", { level: 1, name: "Turn every lead into an opportunity." }),
    ).toBeVisible();
    await expect(page.getByText("Portfolio project · fictional demo data")).toBeVisible();
    await expect(page.getByText(/self-initiated portfolio project/).first()).toBeAttached();
    await expect(page.locator("figure[data-hero-preview] figcaption")).toContainText("fictional");

    for (const name of [
      "Good leads are lost to slow, inconsistent follow-up.",
      "Every decision comes with its reasons.",
      "AI that does the groundwork, people who make the calls.",
      "From first message to booked meeting.",
      "Works with the tools you already use.",
      "Questions, answered plainly.",
    ]) {
      await expect(page.getByRole("heading", { level: 2, name })).toBeAttached();
    }
    for (const name of ["Gmail", "HubSpot", "Google Calendar", "n8n"]) {
      await expect(page.getByRole("heading", { level: 3, name, exact: true })).toBeAttached();
    }

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
  });

  test("navigation reaches every section and the demo", async ({ page }) => {
    await page.goto("/");
    const links = ["Product", "Features", "How it works", "Integrations"];
    for (const name of links) {
      if (!isDesktop(page)) {
        await page.getByRole("button", { name: "Open menu" }).click();
        await page.getByRole("dialog").getByRole("link", { name, exact: true }).click();
        await expect(page.getByRole("dialog")).toBeHidden();
      } else {
        await page.getByRole("banner").getByRole("link", { name, exact: true }).click();
      }
      const id = name.toLowerCase().replace(/ /g, "-");
      await expect(page).toHaveURL(new RegExp(`#${id}$`));
      await expect(page.locator(`section#${id}`)).toBeInViewport();
    }

    await page.getByRole("link", { name: "See how it works" }).click();
    await expect(page.locator("section#how-it-works")).toBeInViewport();

    await page.getByRole("link", { name: "Explore live demo" }).first().click();
    await expect(page).toHaveURL(/\/demo$/);
    await expect(page.getByRole("button", { name: "Enter the demo" })).toBeVisible();
  });

  test("workflow explainer, product previews and FAQ respond to input", async ({ page }) => {
    await page.goto("/#how-it-works");
    const explainer = page.locator("[data-workflow-explainer]");
    const qualify = explainer.getByRole("tab", { name: /Qualify/ });
    await qualify.click();
    await expect(qualify).toHaveAttribute("aria-selected", "true");
    await expect(explainer.getByRole("tabpanel")).toContainText("Step 3 of 7");
    // Picking a step stops the autoplay; the button offers to resume it.
    await expect(explainer.getByRole("button", { name: "Play steps" })).toBeVisible();
    await expect(explainer).toHaveAttribute("data-playing", "false");

    await page.keyboard.press("ArrowDown");
    const draft = explainer.getByRole("tab", { name: /Draft/ });
    await expect(draft).toHaveAttribute("aria-selected", "true");
    await expect(draft).toBeFocused();

    // Every step is built now (M15): none claims to be in development.
    await explainer.getByRole("tab", { name: /Book/ }).click();
    await expect(explainer.getByRole("tabpanel")).toContainText("Step 6 of 7");
    await expect(explainer.getByText("In development")).toHaveCount(0);

    const previews = page.locator("section#product");
    await previews.getByRole("tab", { name: "Email approval" }).click();
    await expect(previews.getByRole("tabpanel")).toContainText("Pending approval");
    await previews.getByRole("tab", { name: "Workflow runs" }).click();
    await expect(previews.getByRole("tabpanel")).toContainText("AI qualification");

    const faq = page.locator("section#faq details").first();
    await faq.locator("summary").click();
    await expect(faq).toHaveAttribute("open", "");
    await expect(faq).toContainText("no customers");
  });

  test("autoplays only for visitors who allow motion", async ({ browser }) => {
    const reduced = await browser.newContext({ reducedMotion: "reduce" });
    const page = await reduced.newPage();
    await page.goto("/#how-it-works");
    const explainer = page.locator("[data-workflow-explainer]");
    await expect(explainer).toHaveAttribute("data-playing", "false");
    await expect(explainer.getByRole("button", { name: /steps/ })).toHaveCount(0);
    await reduced.close();
  });

  for (const theme of ["light", "dark"] as const) {
    test(`has no axe violations (${theme})`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem("lp-theme", t), theme);
      // Measure settled colors: mid-fade text would fail contrast for a few frames.
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/");
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
        .analyze();
      expect(
        results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`),
      ).toEqual([]);
    });
  }
});
