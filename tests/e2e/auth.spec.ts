import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { localAdmin } from "./support";

const created: string[] = [];

test.afterAll(async () => {
  const admin = localAdmin();
  if (!admin) return;
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  for (const user of data.users.filter((u) => u.email && created.includes(u.email))) {
    await admin.from("workspaces").delete().eq("created_by", user.id);
    await admin.auth.admin.deleteUser(user.id);
  }
});

test("sign up, create a workspace, sign out; the app is protected again", async ({ page }) => {
  const email = `e2e-${randomUUID().slice(0, 12)}@example.com`;
  created.push(email);

  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("E2E Tester");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(`E2e-${randomUUID().slice(0, 8)}-pass1`);
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel("Workspace name").fill("E2E Workspace");
  await page.getByRole("button", { name: "Create workspace" }).click();

  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("heading", { name: "E2E Workspace" })).toBeVisible();
  await page.getByRole("button", { name: "Account menu" }).click();
  await expect(page.getByRole("menu").getByText(email)).toBeVisible();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/app");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fapp$/);
});

test("delete the account from Settings: wrong password first, then everything is gone", async ({
  page,
}) => {
  const email = `e2e-${randomUUID().slice(0, 12)}@example.com`;
  const password = `E2e-${randomUUID().slice(0, 8)}-pass1`;
  created.push(email);
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("E2E Leaver");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel("Workspace name").fill("Leaving Soon");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page).toHaveURL(/\/app$/);

  // Demo visitors never see this card, so a11y.spec.ts can't check it. Without reduced motion
  // axe may read the colors halfway through the opening animation.
  const dialog = page.getByRole("alertdialog");
  const open = page.getByRole("button", { name: "Delete account" });
  const axe = async (where: string) => {
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(
      violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
      where,
    ).toEqual([]);
  };
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.goto("/app/settings");
    await open.hover();
    await axe(`settings (${colorScheme})`);
    await open.click();
    await expect(dialog.getByRole("listitem")).toHaveText(["Leaving Soon"]);
    await axe(`dialog (${colorScheme})`);
    await dialog.getByRole("button", { name: "Delete account" }).hover();
    await axe(`dialog, button hovered (${colorScheme})`);
    if (colorScheme === "light") await dialog.getByRole("button", { name: "Cancel" }).click();
  }

  await dialog.getByLabel("Your password").fill("Not-the-password-1");
  await dialog.getByRole("button", { name: "Delete account" }).click();
  await expect(dialog.getByText("That password is incorrect.")).toBeVisible();

  await dialog.getByLabel("Your password").fill(password);
  await dialog.getByRole("button", { name: "Delete account" }).click();
  await expect(page).toHaveURL(/\/sign-in\?account=deleted$/);
  await expect(page.getByText("Your account and its data were deleted.")).toBeVisible();

  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Email or password is incorrect.")).toBeVisible();
});

test("sign-in rejects bad credentials with a generic message", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Work email").fill(`nobody-${randomUUID().slice(0, 8)}@example.com`);
  await page.getByLabel("Password", { exact: true }).fill("Not-the-password-1");
  await page.getByRole("button", { name: "Sign in" }).click();
  // Next's route announcer is also role="alert", so match ours by its text.
  await expect(
    page.getByRole("alert").filter({ hasText: "Email or password is incorrect." }),
  ).toBeVisible();
});

test("sign-up validates fields before calling the auth server", async ({ page }) => {
  await page.goto("/sign-up");
  await page.getByLabel("Work email").fill("not-an-email");
  await page.getByLabel("Password", { exact: true }).fill("short");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Enter your name.")).toBeVisible();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  await expect(page.getByText("Use at least 8 characters.")).toBeVisible();
  await expect(page.getByLabel("Work email")).toHaveValue("not-an-email");
});

test("ignores off-site redirect targets", async ({ page }) => {
  await page.goto("/sign-in?next=https://evil.example/");
  await expect(page.locator('input[name="next"]')).toHaveValue("/app");
});
