import { randomUUID } from "node:crypto";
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
