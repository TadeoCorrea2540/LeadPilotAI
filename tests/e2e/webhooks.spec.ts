import { createHmac, randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { deleteDemoWorkspaces, enterDemo } from "./support";

const workspaces: string[] = [];
test.afterAll(() => deleteDemoWorkspaces(workspaces));

function post(
  request: APIRequestContext,
  workspaceId: string,
  key: string,
  payload: Record<string, unknown>,
  idempotencyKey: string,
) {
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = `sha256=${createHmac("sha256", key).update(`${timestamp}.${body}`).digest("hex")}`;
  return request.post(`/api/webhooks/leads/${workspaceId}`, {
    headers: {
      "content-type": "application/json",
      "x-lp-timestamp": timestamp,
      "x-lp-signature": signature,
      "x-lp-idempotency-key": idempotencyKey,
    },
    data: body,
  });
}

test("lead webhook: key from Settings, signed delivery, duplicates collapse, bad signature refused", async ({
  page,
}) => {
  const workspaceId = await enterDemo(page);
  workspaces.push(workspaceId);

  await page.goto("/app/settings");
  const card = page.getByTestId("lead-webhook-card");
  await expect(card.getByRole("heading", { name: "Lead webhook" })).toBeVisible();
  await expect(card.getByLabel("Endpoint (POST, JSON)", { exact: true })).toHaveValue(
    new RegExp(`/api/webhooks/leads/${workspaceId}$`),
  );
  await card.getByRole("button", { name: "Reveal signing key" }).click();
  const keyInput = card.getByLabel("Signing key", { exact: true });
  await expect(keyInput).toHaveValue(/^[0-9a-f]{64}$/);
  const key = await keyInput.inputValue();

  const tag = randomUUID().slice(0, 8);
  const lead = {
    external_id: `site-form-${tag}`,
    source: "form",
    full_name: "Ines Webhook",
    email: `ines.${tag}@riverbend.example`,
    company_name: "Riverbend Analytics",
    message: "Could you show us how routing works for a 12-person sales team?",
  };
  const delivery = `delivery-${tag}`;

  const first = await post(page.request, workspaceId, key, lead, delivery);
  expect(first.status()).toBe(201);
  const created = await first.json();
  expect(created).toMatchObject({ status: "created", qualification: "queued" });

  // The same delivery again: the original answer, no second lead.
  const repeat = await post(page.request, workspaceId, key, lead, delivery);
  expect(repeat.status()).toBe(201);
  expect(repeat.headers()["x-lp-replayed"]).toBe("true");
  expect(await repeat.json()).toEqual(created);

  // A new delivery of the same person is matched, not duplicated.
  const again = await post(page.request, workspaceId, key, lead, `delivery-${tag}-2`);
  expect(again.status()).toBe(200);
  expect(await again.json()).toMatchObject({
    status: "duplicate",
    matched_by: "external_id",
    lead_id: created.lead_id,
  });

  const forged = await post(page.request, workspaceId, "f".repeat(64), lead, `delivery-${tag}-3`);
  expect(forged.status()).toBe(401);
  expect(await forged.json()).toEqual({ error: "unauthorized" });

  await page.goto(`/app/leads/${created.lead_id}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ines Webhook");

  // The run shows up under workflow A, triggered by the webhook.
  await page.goto("/app/workflows/lead_ingestion");
  await expect(page.getByText("Runs in the app")).toBeVisible();
  await expect(page.getByText("a-lead-ingestion.json")).toBeVisible();
  await expect(page.getByText("Ines Webhook").first()).toBeVisible();
});
