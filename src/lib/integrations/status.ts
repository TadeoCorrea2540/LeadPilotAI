import type { ServerEnv } from "@/lib/env/schema";

export const INTEGRATION_PROVIDERS = [
  "anthropic",
  "gmail",
  "google_calendar",
  "hubspot",
  "n8n",
] as const;
export type IntegrationProvider = (typeof INTEGRATION_PROVIDERS)[number];

export const isIntegrationProvider = (v: unknown): v is IntegrationProvider =>
  typeof v === "string" && (INTEGRATION_PROVIDERS as readonly string[]).includes(v);

/** The five states the integration center shows. */
export type IntegrationState = "connected" | "disconnected" | "demo" | "config_required" | "error";

/**
 * What the server environment says about a provider, before any test:
 * demo (simulated for demo workspaces), missing (required settings absent),
 * off (configured but switched off; the app simulates or runs it itself),
 * ready (configured and switched on; a test decides connected or error).
 */
export type ConfigState = "demo" | "missing" | "off" | "ready";

export type IntegrationConfig = {
  state: ConfigState;
  /** Names of settings that are missing (names only, never values). */
  missing: string[];
  /** What the integration does in this workspace, each on or off. */
  uses: { label: string; on: boolean }[];
  /** One sentence on what happens right now. */
  summary: string;
};

type Env = Pick<
  ServerEnv,
  | "AI_PROVIDER"
  | "ANTHROPIC_API_KEY"
  | "AI_MODEL_QUALIFY"
  | "DEMO_ALLOW_LIVE_AI"
  | "GOOGLE_CLIENT_ID"
  | "GOOGLE_CLIENT_SECRET"
  | "GOOGLE_REFRESH_TOKEN"
  | "GOOGLE_CALENDAR_ID"
  | "GMAIL_INGEST_LABEL"
  | "GMAIL_INGEST_WORKSPACE_ID"
  | "EMAIL_DELIVERY"
  | "EMAIL_ALLOWED_RECIPIENT_DOMAINS"
  | "CALENDAR_SYNC"
  | "HUBSPOT_ACCESS_TOKEN"
  | "ORCHESTRATOR_DRIVER"
  | "N8N_WEBHOOK_BASE_URL"
  | "APP_TO_N8N_SECRET"
  | "N8N_TO_APP_SECRET"
>;

type Workspace = { id: string; isDemo: boolean };

const unset = (env: Env, keys: (keyof Env)[]) =>
  keys.filter((k) => {
    const v = env[k];
    return v === undefined || v === "" || (Array.isArray(v) && v.length === 0);
  }) as string[];

const GOOGLE_KEYS = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REFRESH_TOKEN"] as const;

const DEMO_SUMMARY =
  "Demo workspace: simulated, no external service is contacted and nothing is sent.";

/** Reads the configuration only: it never contacts a provider or returns a value from env. */
export function integrationConfig(
  provider: IntegrationProvider,
  env: Env,
  ws: Workspace,
): IntegrationConfig {
  switch (provider) {
    case "anthropic": {
      const live = env.AI_PROVIDER === "anthropic";
      const uses = [
        { label: "Qualification, research, drafts, agent and email extraction", on: live },
      ];
      if (ws.isDemo && !env.DEMO_ALLOW_LIVE_AI)
        return { state: "demo", missing: [], uses, summary: DEMO_SUMMARY };
      if (env.AI_PROVIDER === "fixture")
        return {
          state: "off",
          missing: [],
          uses,
          summary: "AI_PROVIDER=fixture: AI results are simulated fixtures, labeled as such.",
        };
      if (env.AI_PROVIDER === "openai")
        return {
          state: "missing",
          missing: ["AI_PROVIDER=anthropic"],
          uses,
          summary: "AI_PROVIDER=openai isn't supported; simulated fixtures are used.",
        };
      const missing = unset(env, ["ANTHROPIC_API_KEY"]);
      return missing.length
        ? { state: "missing", missing, uses, summary: "No API key: simulated fixtures are used." }
        : {
            state: "ready",
            missing,
            uses,
            summary: `Calls the Claude API (${env.AI_MODEL_QUALIFY} and the other AI_MODEL_* settings).`,
          };
    }

    case "gmail": {
      const sending = env.EMAIL_DELIVERY === "gmail";
      const reading =
        !!env.GMAIL_INGEST_WORKSPACE_ID &&
        env.GMAIL_INGEST_WORKSPACE_ID.toLowerCase() === ws.id.toLowerCase();
      const uses = [
        { label: "Sends approved emails to allow-listed domains", on: !ws.isDemo && sending },
        { label: "Reads one label into this workspace (read-only)", on: !ws.isDemo && reading },
      ];
      if (ws.isDemo) return { state: "demo", missing: [], uses, summary: DEMO_SUMMARY };
      const missing = unset(env, [...GOOGLE_KEYS]);
      if (sending) missing.push(...unset(env, ["EMAIL_ALLOWED_RECIPIENT_DOMAINS"]));
      if (reading) missing.push(...unset(env, ["GMAIL_INGEST_LABEL"]));
      if (missing.length)
        return {
          state: "missing",
          missing,
          uses,
          summary:
            "Google credentials are incomplete: approved emails are simulated, no inbox is read.",
        };
      if (!sending && !reading)
        return {
          state: "off",
          missing,
          uses,
          summary:
            "Credentials are set but nothing uses them here: set EMAIL_DELIVERY=gmail to send, or GMAIL_INGEST_WORKSPACE_ID to this workspace to read a label.",
        };
      return {
        state: "ready",
        missing,
        uses,
        summary: "Uses the Gmail API with the server's Google credentials.",
      };
    }

    case "google_calendar": {
      const on = env.CALENDAR_SYNC === "google";
      const uses = [
        { label: "Creates, moves and cancels confirmed meetings", on: !ws.isDemo && on },
      ];
      if (ws.isDemo) return { state: "demo", missing: [], uses, summary: DEMO_SUMMARY };
      const missing = unset(env, [...GOOGLE_KEYS, "GOOGLE_CALENDAR_ID"]);
      if (missing.length)
        return {
          state: "missing",
          missing,
          uses,
          summary: "Meetings are booked in LeadPilot only (simulated calendar).",
        };
      if (!on)
        return {
          state: "off",
          missing,
          uses,
          summary:
            "Configured, but CALENDAR_SYNC isn't google: meetings stay in LeadPilot (simulated).",
        };
      return {
        state: "ready",
        missing,
        uses,
        summary: "Books meetings in the configured Google calendar.",
      };
    }

    case "hubspot": {
      const uses = [
        { label: "Syncs hot and warm leads as contacts and companies", on: !ws.isDemo },
      ];
      if (ws.isDemo) return { state: "demo", missing: [], uses, summary: DEMO_SUMMARY };
      const missing = unset(env, ["HUBSPOT_ACCESS_TOKEN"]);
      return missing.length
        ? {
            state: "missing",
            missing,
            uses: uses.map((u) => ({ ...u, on: false })),
            summary: "No private app token: CRM syncs are simulated and labeled so.",
          }
        : {
            state: "ready",
            missing,
            uses,
            summary: "Syncs to HubSpot with the server's private app token.",
          };
    }

    case "n8n": {
      const on = env.ORCHESTRATOR_DRIVER === "n8n";
      const uses = [
        {
          label: "Sequences qualification, drafts, sends, CRM sync, booking and inbox checks",
          on: !ws.isDemo && on,
        },
      ];
      if (ws.isDemo)
        return {
          state: "demo",
          missing: [],
          uses,
          summary: "Demo workspace: jobs run in the app's own worker.",
        };
      const missing = unset(env, [
        "N8N_WEBHOOK_BASE_URL",
        "APP_TO_N8N_SECRET",
        "N8N_TO_APP_SECRET",
      ]);
      if (missing.length)
        return { state: "missing", missing, uses, summary: "Jobs run in the app's own worker." };
      if (!on)
        return {
          state: "off",
          missing,
          uses,
          summary:
            "Configured, but ORCHESTRATOR_DRIVER isn't n8n: jobs run in the app's own worker.",
        };
      return {
        state: "ready",
        missing,
        uses,
        summary: "Hands jobs to n8n; if n8n doesn't accept, the app runs them itself.",
      };
    }
  }
}

/** The last stored connection test for a provider. */
export type StoredTest = {
  mode: string;
  status: string;
  lastTestAt: string | null;
} | null;

/**
 * The state shown. Configuration wins over any stored result, so a removed
 * credential reads "Configuration required" even if an old test passed, and
 * nothing reads "Connected" without a passing live test of a ready config.
 */
export function integrationState(config: IntegrationConfig, test: StoredTest): IntegrationState {
  switch (config.state) {
    case "demo":
      return "demo";
    case "missing":
      return "config_required";
    case "off":
      return "disconnected";
    case "ready":
      if (!test || test.mode !== "live" || !test.lastTestAt) return "disconnected";
      return test.status === "connected"
        ? "connected"
        : test.status === "error"
          ? "error"
          : "disconnected";
  }
}
