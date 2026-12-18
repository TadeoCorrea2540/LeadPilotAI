import { expect, test } from "@playwright/test";
import { deleteDemoWorkspaces, enterDemo } from "./support";

const workspaces: string[] = [];
test.afterAll(() => deleteDemoWorkspaces(workspaces));

test("agent page: overview, streamed simulated answers with logged tool calls, saved chats", async ({
  page,
}) => {
  workspaces.push(await enterDemo(page));

  await page.goto("/app/agent");
  await expect(page.getByRole("heading", { level: 1, name: "AI Agent" })).toBeVisible();
  // Demo workspaces always run the simulated agent, and it says so.
  await expect(page.getByText("Simulated agent", { exact: true })).toBeVisible();
  await expect(page.getByTestId("agent-simulated-note")).toBeVisible();
  for (const label of ["Agent status", "Leads processed", "Current tasks"]) {
    await expect(page.getByRole("term").filter({ hasText: label })).toBeVisible();
  }
  for (const panel of [
    "agent-review",
    "agent-tasks",
    "agent-tools",
    "agent-runs",
    "agent-research",
    "agent-usage",
    "agent-tool-log",
  ]) {
    await expect(page.locator(`[data-panel="${panel}"]`)).toBeVisible();
  }
  await expect(page.locator('[data-panel="agent-tools"]')).toContainText(
    "Send email or book meetings",
  );

  // A suggested question → a tool call → an answer from its result.
  const chat = page.locator("[data-agent-chat]");
  await chat.getByRole("button", { name: "Which leads should I prioritize today?" }).click();
  await expect(chat.locator('[data-role="user"]')).toHaveText(
    "Which leads should I prioritize today?",
  );
  await expect(
    chat.locator('[data-tool="list_leads"][data-tool-status="succeeded"]'),
  ).toBeVisible();
  await expect(chat.locator('[data-role="assistant"]').last()).toContainText(
    "Start with these open hot and warm leads",
  );
  await expect(
    chat.locator('[data-role="assistant"]').last().getByText("Simulated", { exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/app\/agent\?c=[0-9a-f-]{36}$/);

  // The call is in the log, and the usage table counts the simulated agent at $0.
  await expect(page.locator('[data-tool-log="list_leads"]').first()).toBeVisible();
  await expect(page.locator('[data-panel="agent-usage"]')).toContainText("Agent chat");
  await expect(page.getByTestId("agent-usage-total")).toHaveText("$0.00");

  // A follow-up in the same conversation can only queue a draft for approval.
  const question = chat.getByRole("textbox", { name: "Ask the agent" });
  await question.fill("Why was Diego Mensah classified as cold?");
  await question.press("Enter");
  await expect(
    chat.locator('[data-tool="get_assessment"][data-tool-status="succeeded"]'),
  ).toBeVisible();
  await expect(chat.locator('[data-role="assistant"]').last()).toContainText("/100");
  await question.fill("Draft an email to this lead");
  await question.press("Enter");
  await expect(
    chat.locator('[data-tool="draft_email"][data-tool-status="succeeded"]'),
  ).toBeVisible();
  await expect(chat.locator('[data-role="assistant"]').last()).toContainText(
    "nothing is sent until a person reviews and approves it",
  );

  // The conversation is saved: reloading shows the same exchange.
  await page.reload();
  await expect(chat.locator('[data-role="user"]')).toHaveCount(3);
  await expect(chat.locator('[data-tool="draft_email"]')).toBeVisible();

  // A new chat starts empty, with the suggestions back.
  await chat.getByRole("button", { name: "New chat" }).click();
  await expect(page).toHaveURL(/\/app\/agent$/);
  await expect(chat.getByRole("list", { name: "Suggested questions" })).toBeVisible();
});
