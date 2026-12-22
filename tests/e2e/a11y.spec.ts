import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { deleteDemoWorkspaces, enterDemo, isDesktop, localAdmin } from "./support";

/**
 * Accessibility gate for every page and the main dialogs: axe (WCAG 2.2 AA plus
 * best practices), one h1, no horizontal overflow, keyboard paths and reduced motion.
 */
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

const created: string[] = [];
test.afterAll(() => deleteDemoWorkspaces(created));

async function start(page: Page) {
  const workspace = await enterDemo(page);
  created.push(workspace);
  return workspace;
}

async function useTheme(page: Page, theme: "light" | "dark") {
  await page.addInitScript((t) => localStorage.setItem("lp-theme", t), theme);
  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
}

/** Axe on what is on screen now (or one part of it), reported as "rule: selectors". */
async function expectNoViolations(page: Page, where: string, part?: string) {
  const axe = new AxeBuilder({ page }).withTags(TAGS);
  if (part) axe.include(part);
  const { violations } = await axe.analyze();
  const found = violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
  );
  expect(found, where).toEqual([]);
}

async function checkPage(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator("[aria-busy=true][aria-label^=Loading]")).toHaveCount(0);
  await expect(page.locator("h1").first(), `${path}: h1 on screen`).toBeVisible();
  await expect(page.locator("h1"), `${path}: one h1`).toHaveCount(1);
  const { overflow, scrolled } = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    scrolled: window.scrollY,
  }));
  expect(overflow, `${path}: horizontal overflow`).toBeLessThanOrEqual(0);
  expect(scrolled, `${path}: opens at the top`).toBe(0);
  await expectNoViolations(page, path);
}

for (const theme of ["light", "dark"] as const) {
  test(`public pages pass axe (${theme})`, async ({ page }) => {
    await useTheme(page, theme);
    for (const path of [
      "/sign-in",
      "/sign-up",
      "/forgot-password",
      "/demo",
      "/privacy",
      "/no-such-page",
    ]) {
      await checkPage(page, path);
    }
  });

  test(`app pages pass axe (${theme})`, async ({ page }) => {
    test.setTimeout(150_000);
    await useTheme(page, theme);
    const workspace = await start(page);
    const admin = localAdmin()!;
    const { data: lead } = await admin
      .from("leads")
      .select("id")
      .eq("workspace_id", workspace)
      .eq("qualification", "hot")
      .limit(1)
      .single();
    const { data: draft } = await admin
      .from("email_drafts")
      .select("id")
      .eq("workspace_id", workspace)
      .eq("status", "pending_approval")
      .limit(1)
      .single();
    for (const path of [
      "/app",
      "/app/leads",
      `/app/leads/${lead!.id}`,
      `/app/leads/${lead!.id}/edit`,
      "/app/leads/new",
      "/app/leads/import",
      "/app/leads/import?source=csv",
      "/app/pipeline",
      "/app/agent",
      "/app/workflows",
      "/app/workflows/research_qualification",
      "/app/workflows/error_recovery",
      "/app/email",
      `/app/email?draft=${draft!.id}`,
      "/app/calendar?view=week",
      "/app/calendar?view=month",
      "/app/calendar?view=agenda",
      "/app/integrations",
      "/app/activity",
      "/app/settings",
      "/app/no-such-page",
    ]) {
      await checkPage(page, path);
    }
  });

  test(`website form passes axe (${theme})`, async ({ page }) => {
    test.setTimeout(90_000);
    await useTheme(page, theme);
    const workspace = await start(page);
    const { data: form } = await localAdmin()!
      .from("lead_forms")
      .insert({ workspace_id: workspace, theme, fields: ["job_title", "company_name", "message"] })
      .select("public_key")
      .single();
    await checkPage(page, "/app/settings");
    await page.getByRole("button", { name: "New address" }).click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await expectNoViolations(page, "new address dialog");
    await page.keyboard.press("Escape");
    // The form's own theme, whatever the visitor's app theme.
    await checkPage(page, `/forms/${form!.public_key}`);
    await checkPage(page, `/forms/${form!.public_key}?embed=1`);
    await checkPage(page, "/forms/00000000000000000000000000000000");
  });

  test(`dialogs and menus pass axe (${theme})`, async ({ page }) => {
    test.setTimeout(90_000);
    await useTheme(page, theme);
    const workspace = await start(page);
    const open = async (trigger: Locator, role: "dialog" | "alertdialog" | "menu") => {
      await trigger.click();
      await expect(page.getByRole(role)).toBeVisible();
      // An open Radix menu traps the focus and hides the rest of the page, so only the menu
      // is checked; page-level rules would report the hidden page.
      await expectNoViolations(
        page,
        `${role} from ${trigger}`,
        role === "menu" ? "[role=menu]" : undefined,
      );
      await page.keyboard.press("Escape");
      await expect(page.getByRole(role)).toBeHidden();
    };
    await open(page.getByRole("button", { name: /^Notifications/ }), "dialog");
    await open(page.getByRole("button", { name: /^Workspace:/ }), "menu");
    await open(page.getByRole("button", { name: "Account menu" }), "menu");
    await open(page.getByRole("button", { name: "Reset demo" }), "alertdialog");
    await open(page.getByRole("button", { name: /^Search or jump to/ }), "dialog");
    if (!isDesktop(page)) {
      await open(page.getByRole("button", { name: "Open navigation" }), "dialog");
    }
    const { data: lead } = await localAdmin()!
      .from("leads")
      .select("id")
      .eq("workspace_id", workspace)
      .eq("qualification", "hot")
      .limit(1)
      .single();
    await page.goto(`/app/leads/${lead!.id}`);
    const meetings = page.getByTestId("meetings-card");
    await open(meetings.getByRole("button", { name: "Schedule", exact: true }), "dialog");
    await open(page.getByRole("button", { name: "Override score" }), "dialog");
  });
}

test("the skip link jumps past the navigation", async ({ page }) => {
  await start(page);
  await page.goto("/app/leads");
  await expect(page.getByRole("heading", { level: 1, name: "Leads" })).toBeVisible();
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest("main"))).toBe(true);
});

test("every Tab stop shows where the focus is", async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await start(page);
  for (const path of ["/app", "/app/leads", "/app/pipeline", "/app/agent", "/app/settings"]) {
    await page.goto(path);
    await expect(page.locator("[aria-busy=true][aria-label^=Loading]")).toHaveCount(0);
    const hidden: string[] = [];
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      const missing = await page.evaluate(async () => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const look = () => {
          const s = getComputedStyle(el);
          return [
            s.outlineStyle,
            s.outlineWidth,
            s.boxShadow,
            s.borderColor,
            s.backgroundColor,
            s.textDecorationLine,
          ].join("|");
        };
        const frame = () =>
          new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        await frame();
        const focused = look();
        el.blur();
        await frame();
        const plain = look();
        el.focus({ preventScroll: true });
        return focused === plain ? el.outerHTML.slice(0, 160) : null;
      });
      if (missing) hidden.push(missing);
    }
    expect(hidden, path).toEqual([]);
  }
});

test("dialogs keep the focus inside and give it back", async ({ page }) => {
  await start(page);
  const inside = (role: string) =>
    page.evaluate((r) => !!document.activeElement?.closest(`[role=${r}]`), role);
  const cases: { trigger: Locator; role: "dialog" | "alertdialog" }[] = [
    { trigger: page.getByRole("button", { name: "Reset demo" }), role: "alertdialog" },
    { trigger: page.getByRole("button", { name: /^Search or jump to/ }), role: "dialog" },
  ];
  if (!isDesktop(page)) {
    cases.push({ trigger: page.getByRole("button", { name: "Open navigation" }), role: "dialog" });
  }
  for (const { trigger, role } of cases) {
    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole(role)).toBeVisible();
    for (let i = 0; i < 16; i++) {
      await page.keyboard.press("Tab");
      expect(await inside(role), `Tab ${i + 1} stays in the ${role}`).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(page.getByRole(role)).toBeHidden();
    await expect(trigger).toBeFocused();
  }

  // Opened from something that is gone by then: a menu item, and the palette.
  const reset = page.getByRole("alertdialog");
  const workspaceMenu = page.getByRole("button", { name: /^Workspace:/ });
  await workspaceMenu.click();
  await page.getByRole("menuitem", { name: /^Reset demo/ }).click();
  await expect(reset).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(workspaceMenu).toBeFocused();

  const search = page.getByRole("button", { name: /^Search or jump to/ });
  await search.click();
  await page.getByRole("option", { name: "Reset demo data" }).click();
  await expect(reset).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(search).toBeFocused();
});

test("reduced motion leaves no lasting animation", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const lasting = () =>
    page.evaluate(() =>
      document
        .getAnimations()
        .map((a) => Number(a.effect?.getComputedTiming().activeDuration ?? 0))
        .filter((ms) => ms > 50),
    );
  await page.goto("/");
  expect(await lasting()).toEqual([]);
  await start(page);
  await page.getByRole("button", { name: "Reset demo" }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  expect(await lasting()).toEqual([]);
});

test("unknown pages keep their surroundings", async ({ page }) => {
  await page.goto("/no-such-page");
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  await page.getByRole("link", { name: "Go to the home page" }).click();
  await expect(page).toHaveURL(/\/$/);

  await start(page);
  await page.goto("/app/no-such-page");
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Account menu" })).toBeVisible();
  await page.getByRole("link", { name: "Back to overview" }).click();
  await expect(page).toHaveURL(/\/app$/);
});

test("a table that doesn't fit can be scrolled with the keyboard", async ({ page }) => {
  await start(page);
  await page.goto("/app/agent");
  const table = page.locator("[data-slot=table-container]");
  await expect(table).toHaveCount(1);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(table).not.toHaveAttribute("tabindex");
  // 320 px is the width WCAG 1.4.10 asks for.
  await page.setViewportSize({ width: 320, height: 800 });
  await expect(table).toHaveAttribute("tabindex", "0");
  await expectNoViolations(page, "/app/agent at 320 px");
  await table.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => table.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
});

test("the workflow diagram fits its box without jumping", async ({ page }) => {
  await start(page);
  // Before any script runs, the server's HTML already reserves the final height.
  await page.goto("/app/workflows/research_qualification");
  const box = page.locator(".workflow-diagram");
  await expect(box.locator("[data-step]")).toHaveCount(6);
  const measure = () =>
    box.evaluate((el) => {
      const outer = el.getBoundingClientRect();
      const nodes = [...el.querySelectorAll("[data-step]")].map((n) => n.getBoundingClientRect());
      return {
        top: Math.min(...nodes.map((n) => n.top)) - outer.top,
        bottom: outer.bottom - Math.max(...nodes.map((n) => n.bottom)),
        left: Math.min(...nodes.map((n) => n.left)) - outer.left,
        right: outer.right - Math.max(...nodes.map((n) => n.right)),
      };
    });
  for (const width of [page.viewportSize()!.width, 1100, 600]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(async () => {
      const gap = await measure();
      expect(gap.top).toBeCloseTo(24, 0);
      expect(gap.bottom).toBeCloseTo(24, 0);
      expect(Math.abs(gap.left - gap.right)).toBeLessThanOrEqual(1);
      expect(gap.left).toBeGreaterThanOrEqual(0);
    }).toPass({ timeout: 5000 });
  }
});
