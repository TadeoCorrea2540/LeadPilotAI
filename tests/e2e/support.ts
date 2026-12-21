import { existsSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { expect, type Page } from "@playwright/test";

// Runs against the local Supabase stack (`npm run db:start && npm run db:env`).
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

/** Service-role client for test cleanup; refuses anything but a local stack. */
export function localAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key || !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

/** Deletes demo workspaces created by tests and their anonymous owners. */
export async function deleteDemoWorkspaces(ids: string[]) {
  const admin = localAdmin();
  if (!admin || ids.length === 0) return;
  const { data } = await admin.from("workspaces").select("created_by").in("id", ids);
  await admin.from("workspaces").delete().in("id", ids);
  for (const { created_by } of data ?? []) {
    if (!created_by) continue;
    const { data: user } = await admin.auth.admin.getUserById(created_by);
    if (user.user?.is_anonymous) await admin.auth.admin.deleteUser(created_by);
  }
}

/** Starts a demo from /demo and returns the new workspace id. */
export async function enterDemo(page: Page): Promise<string> {
  await page.goto("/demo");
  await page.getByRole("button", { name: "Enter the demo" }).click();
  await expect(page).toHaveURL(/\/app$/);
  const overview = page.locator("[data-workspace-id]");
  await expect(overview).toBeVisible();
  return (await overview.getAttribute("data-workspace-id"))!;
}

export const isDesktop = (page: Page) => (page.viewportSize()?.width ?? 0) >= 1024;

/** Opens an app section from the sidebar, or from the menu on small screens. */
export async function openSection(page: Page, name: string) {
  if (isDesktop(page)) {
    await page
      .getByRole("navigation", { name: "Workspace" })
      .getByRole("link", { name, exact: true })
      .click();
  } else {
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page.getByRole("dialog").getByRole("link", { name, exact: true }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
  }
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
}

/** YYYY-MM-DD of the first weekday at least `days` ahead, so free slots exist. */
export function weekdayAhead(days: number): string {
  const day = new Date(Date.now() + days * 86_400_000);
  while ([0, 6].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}
