import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";
import { deleteDemoWorkspaces, enterDemo, localAdmin } from "./support";

const workspaces: string[] = [];
test.afterAll(() => deleteDemoWorkspaces(workspaces));

/** Creates the workspace's website form in Settings and returns its link and embed code. */
async function createForm(page: Page) {
  workspaces.push(await enterDemo(page));
  await page.goto("/app/settings");
  const card = page.getByTestId("lead-form-card");
  await expect(card.getByRole("heading", { name: "Website form" })).toBeVisible();
  await card.getByRole("button", { name: "Create website form" }).click();
  const link = card.getByLabel("Link", { exact: true });
  await expect(link).toHaveValue(/\/forms\/[0-9a-f]{32}$/);
  return {
    card,
    url: new URL(await link.inputValue()),
    embedCode: await card.getByLabel("Embed code", { exact: true }).inputValue(),
  };
}

/** Fills the visitor's side of the form; the token needs two seconds on the page. */
async function fillAndSend(
  form: Page | ReturnType<Page["frameLocator"]>,
  name: string,
  email: string,
) {
  await form.getByLabel("Full name").fill(name);
  await form.getByLabel("Work email").fill(email);
  await form.getByLabel(/^Company(?! website)/).fill("Riverbend Analytics");
  await form.getByLabel(/^How can we help/).fill("Can we book a demo this month?");
}

test("website form: an admin sets it up, a visitor sends it, the lead arrives", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const { card, url } = await createForm(page);

  await card.getByRole("checkbox", { name: "Job title" }).click();
  await card.getByRole("checkbox", { name: "When do you want to start?" }).click();
  await card.getByRole("checkbox", { name: "Company website" }).click();
  await card.getByLabel("Title", { exact: true }).fill("Talk to Northlight");
  await card.getByRole("button", { name: "Save website form" }).click();
  await expect(card.getByText("Website form saved.")).toBeVisible();

  // The visitor has no account and no cookies.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(url.pathname);
  await expect(visitor.getByRole("heading", { name: "Talk to Northlight" })).toBeVisible();
  await expect(visitor.getByText("Messages go to a temporary demo workspace")).toBeVisible();
  const tag = randomUUID().slice(0, 8);
  await fillAndSend(visitor, "Ines Visitor", `ines.${tag}@riverbend.example`);
  await visitor.getByLabel(/^Job title/).fill("Head of Sales");
  // People type the bare domain; the browser must not demand https://.
  await visitor.getByLabel(/^Company website/).fill("riverbend.example");
  await visitor.getByRole("combobox", { name: /^When do you want to start/ }).click();
  await visitor.getByRole("option", { name: "As soon as possible" }).click();
  await visitor.waitForTimeout(2_100);
  await visitor.getByRole("button", { name: "Send message" }).click();
  await expect(visitor.getByRole("heading", { name: "Message sent" })).toBeFocused();

  await page.goto("/app/leads");
  await expect(page.getByRole("link", { name: "Ines Visitor" })).toBeVisible();
  const admin = localAdmin();
  if (admin) {
    const { data } = await admin
      .from("leads")
      .select("urgency, job_title, companies(domain)")
      .eq("email_normalized", `ines.${tag}@riverbend.example`)
      .single();
    expect(data).toEqual({
      urgency: "high",
      job_title: "Head of Sales",
      companies: { domain: "riverbend.example" },
    });
  }

  // A new address retires the old link.
  await page.goto("/app/settings");
  await card.getByRole("button", { name: "New address" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Create new address" }).click();
  await expect(card.getByLabel("Link", { exact: true })).not.toHaveValue(url.href);
  await visitor.goto(url.pathname);
  await expect(visitor.getByRole("heading", { name: "This form is not available" })).toBeVisible();
});

test("website form: the embed code works on another site and sizes its frame", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const { url, embedCode: pasted } = await createForm(page);
  expect(pasted).toContain(`${url.href}?embed=1`);
  // The code names the configured site URL; point it at the server under test.
  const embedCode = pasted.replaceAll(url.origin, new URL(page.url()).origin);

  // A customer's site on another origin, with only the pasted code on it. It is a
  // real local server: Chrome refuses to let a site it can't place frame localhost.
  const site: Server = createServer((_, res) => {
    res.setHeader("content-type", "text/html");
    res.end(`<!doctype html><title>Customer site</title><h1>Contact</h1>${embedCode}`);
  });
  await new Promise<void>((done) => site.listen(0, "127.0.0.1", done));
  const host = await (await browser.newContext()).newPage();
  await host.goto(`http://127.0.0.1:${(site.address() as AddressInfo).port}/`);
  const frame = host.frameLocator("iframe");
  await expect(frame.getByRole("heading", { name: "Contact us" })).toBeVisible();
  await expect
    .poll(() => host.locator("iframe").evaluate((f) => (f as HTMLIFrameElement).style.height))
    .not.toBe("640px");

  const tag = randomUUID().slice(0, 8);
  await fillAndSend(frame, "Framed Visitor", `framed.${tag}@riverbend.example`);
  await host.waitForTimeout(2_100);
  await frame.getByRole("button", { name: "Send message" }).click();
  await expect(frame.getByRole("heading", { name: "Message sent" })).toBeVisible();
  await page.goto("/app/leads");
  await expect(page.getByRole("link", { name: "Framed Visitor" })).toBeVisible();
  site.close();
});

test("website form: only the form page may be framed", async ({ request }) => {
  const form = (await request.get("/forms/00000000000000000000000000000000")).headers();
  expect(form["content-security-policy"]).toContain("frame-ancestors *");
  expect(form["x-frame-options"]).toBeUndefined();
  const app = (await request.get("/sign-in")).headers();
  expect(app["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(app["x-frame-options"]).toBe("DENY");
});

test("ideal customer: an admin describes who they sell to, and it stays saved", async ({
  page,
}) => {
  workspaces.push(await enterDemo(page));
  await page.goto("/app/settings");
  const card = page.getByTestId("ideal-customer-card");
  await expect(card.getByRole("heading", { name: "Ideal customer" })).toBeVisible();
  // Wait for the demo's saved profile: typing before the form is ready joined the two
  // (seen once at 390 px).
  await expect(card.getByLabel(/^Industries/)).not.toHaveValue("");
  await card.getByLabel(/^Industries/).fill("Logistics, dental clinics, logistics");
  await card.getByLabel(/^Regions/).fill("Spain\nPortugal");
  const size = card.getByRole("checkbox", { name: "51-200" });
  if ((await size.getAttribute("aria-checked")) !== "true") await size.click();
  await card.getByRole("button", { name: "Save ideal customer" }).click();
  await expect(card.getByText("Ideal customer saved.")).toBeVisible();

  await page.reload();
  await expect(card.getByLabel(/^Industries/)).toHaveValue("Logistics, dental clinics");
  await expect(card.getByLabel(/^Regions/)).toHaveValue("Spain, Portugal");
  await expect(card.getByRole("checkbox", { name: "51-200" })).toBeChecked();
});
