import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { deleteDemoWorkspaces, enterDemo, localAdmin } from "./support";

const workspaces: string[] = [];
test.afterAll(() => deleteDemoWorkspaces(workspaces));

test("recovery queue: retry a safe job, resolve a send, dismiss", async ({ page }) => {
  const admin = localAdmin();
  test.skip(!admin, "needs the local Supabase stack");
  const ws = await enterDemo(page);
  workspaces.push(ws);

  await page.goto("/app/workflows/error_recovery");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("G · Error handling & recovery");
  await expect(page.getByText("Runs in the app", { exact: true })).toBeVisible();
  const queue = page.getByTestId("recovery-queue");
  await expect(queue.getByText("Nothing needs attention.")).toBeVisible();

  // Two failures, as the worker would leave them.
  const { data: lead } = await admin!
    .from("leads")
    .select("id, full_name")
    .eq("workspace_id", ws)
    .eq("qualification", "hot")
    .limit(1)
    .single();
  const finished = new Date().toISOString();
  const insert = async (row: Record<string, unknown>) => {
    const { error } = await admin!.from("automation_jobs").insert({
      workspace_id: ws,
      attempts: 3,
      idempotency_key: `e2e:${randomUUID()}`,
      finished_at: finished,
      ...row,
    });
    expect(error).toBeNull();
  };
  await insert({
    type: "crm.sync",
    status: "dead",
    lead_id: lead!.id,
    payload: { leadId: lead!.id, trigger: "manual" },
    last_error: "HubSpot rate limit reached while trying to create the contact.",
  });
  await insert({
    type: "email.send",
    status: "needs_review",
    payload: {},
    last_error: "Worker stopped during an email send; delivery outcome unknown",
  });
  await page.reload();

  const sync = queue.locator('[data-job-type="crm.sync"]');
  const send = queue.locator('[data-job-type="email.send"]');
  await expect(sync.getByText("Out of retries")).toBeVisible();
  await expect(sync.getByText(lead!.full_name)).toBeVisible();
  await expect(send.getByText("Needs a person")).toBeVisible();
  // A send is never retried from here: it is resolved where it happened.
  await expect(send.getByRole("button", { name: /^Retry/ })).toHaveCount(0);
  await expect(send.getByRole("link", { name: "Resolve" })).toHaveAttribute("href", "/app/email");

  await sync.getByRole("button", { name: "Retry: HubSpot sync" }).click();
  await expect(page.getByText("Queued again.")).toBeVisible();
  await expect(sync).toHaveCount(0);

  await send.getByRole("button", { name: "Dismiss: Email send" }).click();
  await expect(send).toHaveCount(0);
  await expect(queue.getByText("Nothing needs attention.")).toBeVisible();

  // The retry ran (simulated CRM in the demo) and both actions are audited.
  await page.goto("/app/activity?kind=audit");
  const list = page.getByTestId("activity-list");
  await expect(list.locator('[data-action="job.retry_requested"]')).toHaveCount(1);
  await expect(list.locator('[data-action="job.dismissed"]')).toHaveCount(1);
});
