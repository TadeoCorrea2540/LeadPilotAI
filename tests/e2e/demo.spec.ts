import { expect, test } from "@playwright/test";
import { E2E_CRON_SECRET } from "../../playwright.config";
import { deleteDemoWorkspaces, enterDemo, isDesktop } from "./support";

const workspaces: string[] = [];
test.afterAll(() => deleteDemoWorkspaces(workspaces));

test("two visitors get isolated demos; reset restores only the caller's", async ({
  page,
  browser,
}) => {
  const a = await enterDemo(page);
  workspaces.push(a);
  await expect(page.getByRole("region", { name: "Demo workspace" })).toBeVisible();
  // All 51 sample leads arrived within the last 90 days.
  await page.goto("/app?range=90");
  await expect(page.locator('[data-kpi="leads"] [data-kpi-value]')).toHaveText("51");

  const other = await browser.newContext();
  const pageB = await other.newPage();
  const b = await enterDemo(pageB);
  workspaces.push(b);
  expect(b).not.toBe(a);

  // Visitor A changes their demo…
  await page.goto("/app/settings");
  await page.getByLabel("Workspace name").fill("Changed by A");
  await page.getByRole("button", { name: "Rename workspace" }).click();
  await expect(page.getByText("Workspace renamed.")).toBeVisible();

  // …which B does not see.
  await pageB.reload();
  await expect(pageB.getByRole("heading", { level: 1 })).toHaveText("Demo workspace");

  // A resets: fresh sample data in a new workspace.
  await page.goto("/app");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Changed by A");
  await page
    .getByRole("region", { name: "Demo workspace" })
    .getByRole("button", { name: "Reset demo" })
    .click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Reset demo" }).click();
  await expect(page.getByText("Demo data restored.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Demo workspace");
  const aAfterReset = await page.locator("[data-workspace-id]").getAttribute("data-workspace-id");
  workspaces.push(aAfterReset!);
  expect(aAfterReset).not.toBe(a);

  // B's demo is untouched.
  await pageB.reload();
  await expect(pageB.locator("[data-workspace-id]")).toHaveAttribute("data-workspace-id", b);
  await other.close();
});

test("navigation: sidebar or mobile menu, command palette and g-shortcuts", async ({ page }) => {
  workspaces.push(await enterDemo(page));

  if (isDesktop(page)) {
    await page
      .getByRole("navigation", { name: "Workspace" })
      .getByRole("link", { name: "Leads" })
      .click();
  } else {
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page.getByRole("dialog").getByRole("link", { name: "Leads" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
  }
  await expect(page).toHaveURL(/\/app\/leads$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Leads");

  // The palette also finds leads by name.
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder("Search leads, pages and actions…").fill("Theo Mbeki");
  await page.getByRole("option", { name: /Theo Mbeki/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Theo Mbeki");

  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder("Search leads, pages and actions…").fill("calendar");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/calendar$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Calendar");
  // Shortcuts are ignored while any dialog is open, including mid close animation.
  await expect(page.getByRole("dialog")).toBeHidden();

  await page.keyboard.press("g");
  await page.keyboard.press("s");
  await expect(page).toHaveURL(/\/app\/settings$/);
});

test("exit demo deletes the session and returns home", async ({ page }) => {
  workspaces.push(await enterDemo(page));
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Exit demo" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/app");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fapp$/);
});

test("demo cleanup endpoint requires the cron secret", async ({ request }) => {
  test.skip(!!process.env.E2E_BASE_URL, "needs the test server's CRON_SECRET");
  const url = "/api/internal/cron/cleanup";
  expect((await request.get(url)).status()).toBe(401);
  expect(
    (await request.get(url, { headers: { authorization: "Bearer wrong-secret" } })).status(),
  ).toBe(401);
  const ok = await request.get(url, { headers: { authorization: `Bearer ${E2E_CRON_SECRET}` } });
  expect(ok.status()).toBe(200);
  expect(await ok.json()).toMatchObject({ ok: true });
});
