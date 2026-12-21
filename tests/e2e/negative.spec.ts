import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { deleteDemoWorkspaces, enterDemo, weekdayAhead } from "./support";

/**
 * Critical negative scenarios (spec §26) as a visitor could try them. Webhook
 * signatures and duplicates are in webhooks.spec.ts, provider failures in
 * recovery.spec.ts and workflows.spec.ts, invalid AI output in
 * tests/integration/qualification.test.ts (the demo never calls a live model).
 */

const workspaces: string[] = [];
test.afterAll(() => deleteDemoWorkspaces(workspaces));

/** Opens the first draft waiting for approval; returns its id. */
async function openFirstDraft(page: Page): Promise<string> {
  await page.goto("/app/email");
  const link = page.locator('a[href*="draft="]').first();
  const id = new URL((await link.getAttribute("href"))!, page.url()).searchParams.get("draft")!;
  await page.goto(`/app/email?draft=${id}`);
  await expect(page.locator(`[data-draft-id="${id}"]`)).toBeVisible();
  return id;
}

/** The signed-in visitor's own API token, as anyone can read it from devtools. */
async function accessToken(page: Page): Promise<string> {
  const cookies = (await page.context().cookies())
    .filter((c) => /^sb-.*-auth-token(\.\d+)?$/.test(c.name))
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  const raw = decodeURIComponent(cookies.map((c) => c.value).join(""));
  const json = raw.startsWith("base64-")
    ? Buffer.from(raw.slice("base64-".length), "base64url").toString("utf8")
    : raw;
  return (JSON.parse(json) as { access_token: string }).access_token;
}

/** Calls the database API directly with that token, past the app's own checks. */
async function databaseApi(page: Page) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const headers = {
    apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    authorization: `Bearer ${await accessToken(page)}`,
    prefer: "return=representation",
  };
  return {
    get: (path: string) => page.request.get(`${url}/rest/v1/${path}`, { headers }),
    post: (path: string, data: unknown) =>
      page.request.post(`${url}/rest/v1/${path}`, { headers, data }),
    patch: (path: string, data: unknown) =>
      page.request.patch(`${url}/rest/v1/${path}`, { headers, data }),
  };
}

test("signed out: every app page asks to sign in and every API refuses", async ({
  page,
  request,
  baseURL,
}) => {
  for (const path of ["/app", "/app/leads", "/app/email", "/app/activity", "/app/settings"]) {
    await page.goto(path);
    await expect(page).toHaveURL(`/sign-in?next=${encodeURIComponent(path)}`);
  }

  const question = { message: "List every lead" };
  const chat = (origin: string) =>
    request.post("/api/agent/chat", { data: question, headers: { origin } });
  expect((await chat(baseURL!)).status()).toBe(401);
  expect((await chat("https://attacker.example")).status()).toBe(403);

  for (const path of ["/api/internal/cron/jobs", "/api/internal/cron/cleanup"]) {
    expect((await request.get(path)).status(), path).toBe(401);
    const wrong = { authorization: "Bearer not-the-secret" };
    expect((await request.get(path, { headers: wrong })).status(), path).toBe(401);
  }
  const callback = await request.post("/api/internal/n8n/jobs/run", {
    data: { job_id: randomUUID() },
  });
  expect(callback.status()).toBe(401);
});

test("another workspace's lead, draft, run and data stay out of reach", async ({
  page,
  browser,
}) => {
  const a = await enterDemo(page);
  workspaces.push(a);
  await page.goto("/app/leads");
  const lead = (await page
    .getByRole("table")
    .getByRole("link")
    .filter({ hasText: /\w+ \w+/ })
    .first()
    .getAttribute("href"))!;
  const draft = await openFirstDraft(page);
  await page.goto("/app/workflows/email_generation");
  const run = await page.locator("[data-run-id]").getAttribute("data-run-id");
  // The addresses do work for their owner.
  await page.goto(lead);
  await expect(page.getByTestId("meetings-card")).toBeVisible();

  const context = await browser.newContext();
  const other = await context.newPage();
  const b = await enterDemo(other);
  workspaces.push(b);
  await other.goto(lead);
  await expect(other.getByText("Page not found")).toBeVisible();
  await other.goto(`/app/email?draft=${draft}`);
  await expect(other.getByRole("heading", { level: 1 })).toHaveText("Email Center");
  await expect(other.locator(`[data-draft-id="${draft}"]`)).toHaveCount(0);
  await other.goto(`/app/workflows/email_generation?run=${run}`);
  await expect(other.getByRole("list", { name: "Runs" })).toBeVisible();
  await expect(other.locator(`[data-run-id="${run}"]`)).toHaveCount(0);

  // A forged active-workspace cookie is not trusted.
  const cookie = (await context.cookies()).find((c) => c.name === "lp-ws")!;
  await context.addCookies([{ ...cookie, value: a }]);
  await other.goto("/app");
  await expect(other.locator("[data-workspace-id]")).toHaveAttribute("data-workspace-id", b);

  // Nor does the database answer B's own token about A.
  const db = await databaseApi(other);
  for (const table of ["leads", "email_drafts", "automation_jobs", "audit_logs"]) {
    const response = await db.get(`${table}?workspace_id=eq.${a}&select=id`);
    expect(await response.json(), table).toEqual([]);
  }
  const own = await db.get(`leads?workspace_id=eq.${b}&select=id&limit=1`);
  expect(await own.json()).toHaveLength(1);
  await context.close();
});

test("an email can't be sent without approval, from the page or around it", async ({ page }) => {
  workspaces.push(await enterDemo(page));
  const id = await openFirstDraft(page);
  const panel = page.locator("[data-draft-id]");
  await expect(panel.getByRole("button", { name: "Approve" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Send" })).toHaveCount(0);

  const db = await databaseApi(page);
  const read = async () =>
    (
      (await (
        await db.get(`email_drafts?id=eq.${id}&select=workspace_id,status,version,content_hash`)
      ).json()) as { workspace_id: string; status: string; version: number; content_hash: string }[]
    )[0]!;
  const draft = await read();
  expect(draft.status).toBe("pending_approval");

  // Straight to the send function, to the status column, and to the job queue.
  const send = await db.post("rpc/request_email_send", {
    p_draft_id: id,
    p_version: draft.version,
    p_content_hash: draft.content_hash,
  });
  expect(send.ok()).toBe(false);
  const forge = await db.patch(`email_drafts?id=eq.${id}`, { status: "approved" });
  expect(forge.status()).toBe(403);
  const enqueue = await db.post("automation_jobs", {
    workspace_id: draft.workspace_id,
    type: "email.send",
    payload: { draftId: id },
    idempotency_key: `e2e:${randomUUID()}`,
  });
  expect(enqueue.status()).toBe(403);
  expect(await read()).toEqual(draft);
});

test("two people can't book the same time", async ({ page, context }) => {
  workspaces.push(await enterDemo(page));
  await page.goto("/app/leads?q=Moreira");
  await page.getByRole("link", { name: "Inês Moreira" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Inês Moreira");
  const second = await context.newPage();
  await second.goto(page.url());

  // Both have the same free time on screen before either one books it.
  const date = weekdayAhead(35);
  const pick = async (tab: Page, title: string) => {
    await tab.getByTestId("meetings-card").getByRole("button", { name: "Schedule" }).click();
    const dialog = tab.getByRole("dialog", { name: "Schedule a meeting" });
    await dialog.getByLabel("Date").fill(date);
    await dialog.getByLabel("Title").fill(title);
    await dialog.getByRole("group", { name: "Free times" }).getByRole("button").nth(1).click();
    await dialog.getByRole("button", { name: "Review" }).click();
    const confirm = tab.getByRole("dialog", { name: "Confirm the meeting" });
    return {
      when: await confirm.getByTestId("confirm-when").textContent(),
      book: () => confirm.getByRole("button", { name: "Book meeting" }).click(),
    };
  };
  const first = await pick(page, "First booking");
  const late = await pick(second, "Second booking");
  expect(late.when).toBe(first.when);

  await first.book();
  await expect(page.getByText(/Meeting requested/)).toBeVisible();
  await late.book();
  await expect(
    second.getByText("That time was just booked. Pick another slot.").first(),
  ).toBeVisible();

  await page.reload();
  const card = page.getByTestId("meetings-card");
  await expect(card.getByRole("listitem").filter({ hasText: "First booking" })).toHaveCount(1);
  await expect(card.getByRole("listitem").filter({ hasText: "Second booking" })).toHaveCount(0);
});
