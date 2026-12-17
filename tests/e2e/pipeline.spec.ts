import { expect, test, type Page } from "@playwright/test";
import { deleteDemoWorkspaces, enterDemo, isDesktop, localAdmin } from "./support";

const workspaces: string[] = [];
test.afterAll(() => deleteDemoWorkspaces(workspaces));

const column = (page: Page, stage: string) => page.locator(`[data-stage="${stage}"]`);

async function stageCounts(page: Page) {
  const counts = await page.locator("[data-stage-count]").allTextContents();
  return counts.map((c) => Number.parseInt(c, 10));
}

test("pipeline: move leads by menu, keyboard and drag, with history and undo", async ({ page }) => {
  workspaces.push(await enterDemo(page));
  await page.goto("/app/pipeline");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pipeline");
  await expect(page.locator("[data-stage]")).toHaveCount(7);
  expect((await stageCounts(page)).reduce((a, b) => a + b, 0)).toBe(50);

  // The first lead in New; its AI label must survive every move.
  const card = column(page, "new").locator("li").first();
  const name = (await card.getByRole("link").textContent())!;
  const href = (await card.getByRole("link").getAttribute("href"))!;
  const label = await card.locator('[data-slot="badge"]').first().textContent();

  // Menu move, then undo from the toast.
  await page.getByRole("button", { name: `Move ${name} to…` }).click();
  await page.getByRole("menuitemradio", { name: "Qualified" }).click();
  await expect(column(page, "qualified").getByRole("link", { name })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(column(page, "new").getByRole("link", { name })).toBeAttached();
  await expect(column(page, "qualified").getByRole("link", { name })).toHaveCount(0);
  // The undo is saved (its own toast) before the next move starts.
  await expect(page.getByText(`Moved ${name} to New.`)).toBeVisible();

  // Keyboard: pick up, one column right, drop.
  await page.getByRole("button", { name: `Drag ${name}` }).focus();
  await page.keyboard.press("Space");
  // "Picked up…" is replaced at once by where the card is.
  await expect(page.getByRole("status").filter({ hasText: `${name} is over New` })).toBeAttached();
  // dnd-kit starts listening for arrows in a setTimeout(0) after pick-up; a later
  // setTimeout(0) runs after it. (A person can't press that fast.)
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("status").filter({ hasText: "over Researching" })).toBeAttached();
  await page.keyboard.press("Space");
  await expect(column(page, "researching").getByRole("link", { name })).toBeAttached();

  // Lost asks for an optional reason.
  await page.getByRole("button", { name: `Move ${name} to…` }).click();
  await page.getByRole("menuitemradio", { name: "Lost" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Reason (optional)").fill("Chose another vendor");
  await dialog.getByRole("button", { name: "Move to Lost" }).click();
  await expect(column(page, "lost").getByRole("link", { name })).toBeAttached();
  await expect(column(page, "lost").locator("li").filter({ hasText: name })).toContainText(label!);

  // Pointer drag (desktop): from Lost back to Contacted by the handle.
  if (isDesktop(page)) {
    // Lost is the last column; on narrower desktops the board scrolls to it.
    const grip = page.getByRole("button", { name: `Drag ${name}` });
    await grip.scrollIntoViewIfNeeded();
    const handle = await grip.boundingBox();
    const target = await column(page, "contacted").boundingBox();
    await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + handle!.height / 2);
    await page.mouse.down();
    await page.mouse.move(target!.x + target!.width / 2, target!.y + 60, { steps: 12 });
    await page.mouse.up();
    await expect(column(page, "contacted").getByRole("link", { name })).toBeAttached();
  }

  // Every move is in the lead's timeline with who made it; qualification unchanged.
  await page.goto(href);
  const timeline = page.locator('[data-slot="card"]').filter({
    has: page.getByText("Timeline", { exact: true }),
  });
  await expect(timeline).toContainText("Stage: Researching → Lost");
  await expect(timeline).toContainText("By you · Chose another vendor");
  await expect(timeline).toContainText("Stage: New → Researching");
  await expect(page.locator("header").getByText(label!, { exact: true }).first()).toBeVisible();
});

test("viewers see the board but can't move leads", async ({ page }) => {
  const admin = localAdmin();
  test.skip(!admin, "needs the local Supabase stack");
  const ws = await enterDemo(page);
  workspaces.push(ws);
  const { error } = await admin!
    .from("workspace_members")
    .update({ role: "viewer" })
    .eq("workspace_id", ws);
  expect(error).toBeNull();

  await page.goto("/app/pipeline");
  await expect(page.getByText("Your role can view the pipeline but not move leads.")).toBeVisible();
  await expect(page.locator("[data-stage]")).toHaveCount(7);
  await expect(page.getByRole("button", { name: /^Drag / })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Move .* to…$/ })).toHaveCount(0);
});
