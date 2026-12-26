import { expect, test } from "@playwright/test";
import { deleteDemoWorkspaces, enterDemo } from "./support";

// Far from any server's clock: dates formatted in the browser's own zone would change the day
// and React would throw away the server's HTML (error 418).
test.use({ timezoneId: "Pacific/Kiritimati", locale: "es-MX" });

test("pages render the same for a visitor in another time zone and language", async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`${new URL(page.url()).pathname}: ${error.message}`));
  const workspace = await enterDemo(page);
  try {
    for (const path of [
      "/app",
      "/app/leads",
      "/app/pipeline",
      "/app/agent",
      "/app/workflows",
      "/app/email",
      "/app/calendar",
      "/app/activity",
    ]) {
      await page.goto(path);
      await expect(page.locator("[aria-busy=true][aria-label^=Loading]")).toHaveCount(0);
      await expect(page.locator("h1")).toBeVisible();
      await page.waitForLoadState("networkidle");
    }
    expect(errors).toEqual([]);
  } finally {
    await deleteDemoWorkspaces([workspace]);
  }
});
