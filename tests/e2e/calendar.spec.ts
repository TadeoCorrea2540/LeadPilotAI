import { expect, test } from "@playwright/test";
import { deleteDemoWorkspaces, enterDemo } from "./support";

const workspaces: string[] = [];
test.afterAll(() => deleteDemoWorkspaces(workspaces));

test("book, reschedule and cancel a meeting from a lead: confirmed by a person, simulated in the demo", async ({
  page,
}) => {
  workspaces.push(await enterDemo(page));
  await page.goto("/app/leads?q=Moreira");
  await page.getByRole("link", { name: "Inês Moreira" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Inês Moreira");

  const card = page.getByTestId("meetings-card");
  await expect(card.getByText(/Simulated in the demo: no calendar event is created/)).toBeVisible();
  await card.getByRole("button", { name: "Schedule" }).click();

  const dialog = page.getByRole("dialog", { name: "Schedule a meeting" });
  // Pick a weekday well ahead so free slots exist whatever today is.
  const day = new Date(Date.now() + 21 * 86_400_000);
  while ([0, 6].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() + 1);
  const date = day.toISOString().slice(0, 10);
  await dialog.getByLabel("Date").fill(date);
  await dialog.getByLabel("Title").fill("E2E intro call");
  const slots = dialog.getByRole("group", { name: "Free times" });
  await expect(slots.getByRole("button").first()).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Review" })).toBeDisabled();
  await slots.getByRole("button").nth(2).click();
  await dialog.getByRole("button", { name: "Review" }).click();

  // The confirmation screen is the approval: nothing is booked before it.
  const confirm = page.getByRole("dialog", { name: "Confirm the meeting" });
  await expect(confirm.getByText("E2E intro call")).toBeVisible();
  await expect(confirm.getByTestId("confirm-when")).toContainText(/\d{1,2}:\d{2}/);
  await confirm.getByRole("button", { name: "Book meeting" }).click();
  await expect(page.getByText(/Meeting requested/)).toBeVisible();

  const meeting = card.getByRole("listitem").filter({ hasText: "E2E intro call" });
  await expect(meeting.getByText("Booked", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(meeting.getByText("Simulated", { exact: true })).toBeVisible();

  // It shows on the calendar, in the workspace's time zone.
  await page.goto(`/app/calendar?view=agenda&date=${date}`);
  await expect(page.getByTestId("calendar-zone")).toContainText("Times in");
  const row = page
    .getByTestId("calendar-agenda")
    .getByRole("link")
    .filter({ hasText: "E2E intro call" });
  await expect(row).toBeVisible();
  await expect(row.getByText("Simulated")).toBeVisible();
  await page.getByRole("link", { name: "Month" }).click();
  await expect(page.getByTestId("calendar-month")).toBeVisible();
  await page.getByRole("link", { name: "Week" }).click();
  const weekItem = page
    .getByTestId("calendar-week")
    .getByRole("link")
    .filter({ hasText: "E2E intro call" });
  await expect(weekItem).toBeVisible();

  // Each meeting links back to its lead, where it can be rescheduled with its own confirmation.
  await weekItem.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Inês Moreira");
  const booked = page
    .getByTestId("meetings-card")
    .getByRole("listitem")
    .filter({ hasText: "E2E intro call" });
  await booked.getByRole("button", { name: "Reschedule" }).click();
  const move = page.getByRole("dialog", { name: /Reschedule/ });
  await move.getByRole("group", { name: "Free times" }).getByRole("button").first().click();
  await move.getByRole("button", { name: "Review" }).click();
  await move.getByRole("button", { name: "Move meeting" }).click();
  await expect(page.getByText("Meeting moved.")).toBeVisible();
  await expect(booked.getByText("Rescheduled", { exact: true })).toBeVisible();

  // Cancel asks first.
  await booked.getByRole("button", { name: "Cancel" }).click();
  const cancel = page.getByRole("alertdialog", { name: "Cancel this meeting?" });
  await cancel.getByLabel(/Reason/).fill("Lead asked to postpone");
  await cancel.getByRole("button", { name: "Cancel meeting" }).click();
  await expect(page.getByText("Meeting cancelled.")).toBeVisible();
  await expect(booked.getByText("Cancelled", { exact: true })).toBeVisible();
});
