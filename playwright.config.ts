import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
export const E2E_CRON_SECRET = "e2e-only-cron-secret-0123456789abcdef";
/** Test-only master secret for lead webhooks (never a real secret). */
export const E2E_LEAD_WEBHOOK_SECRET = "e2e-only-lead-webhook-secret-0123456789abcdef";
/** Test-only secret for the n8n callback, so the endpoint is on and refuses strangers. */
export const E2E_N8N_TO_APP_SECRET = "e2e-only-n8n-to-app-secret-0123456789abcdef";
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;

/**
 * Viewports required by the visual QA plan (ARCHITECTURE.md §12, TASKS.md M20).
 * Chromium only by default; add other browsers once the suite is stable.
 */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "desktop-1440",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      name: "desktop-1920",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1920, height: 1080 } },
    },
    {
      name: "tablet-768",
      use: { ...devices["Desktop Chrome"], viewport: { width: 768, height: 1024 }, hasTouch: true },
    },
    { name: "mobile-390", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } } },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `npm run start -- --port ${PORT}`,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        // Many demo sessions start from 127.0.0.1 during a run.
        env: {
          DEMO_STARTS_PER_IP_PER_HOUR: "10000",
          AUTH_ATTEMPTS_PER_IP_PER_HOUR: "10000",
          // Test-only value for the cleanup cron endpoint (never a real secret).
          CRON_SECRET: E2E_CRON_SECRET,
          LEAD_WEBHOOK_SECRET: E2E_LEAD_WEBHOOK_SECRET,
          N8N_TO_APP_SECRET: E2E_N8N_TO_APP_SECRET,
        },
        timeout: 120_000,
      },
});
