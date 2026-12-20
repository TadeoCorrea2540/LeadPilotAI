import type { BadgeVariant } from "@/components/ui/badge";

export const PROVIDER_LABELS: Record<string, string> = {
  hubspot: "HubSpot",
  gmail: "Gmail",
  google_calendar: "Google Calendar",
  n8n: "n8n",
  anthropic: "AI provider (Claude)",
  openai: "OpenAI",
  research: "Web research",
};

/** Display order; providers without a row are shown as not set up. */
export const PROVIDER_ORDER = ["anthropic", "gmail", "google_calendar", "hubspot", "n8n"] as const;

/**
 * Demo connections never read "Connected" (also enforced by a DB constraint):
 * they say what they are — simulated.
 */
export const INTEGRATION_STATUS: Record<string, { label: string; variant: BadgeVariant }> = {
  connected: { label: "Connected", variant: "success" },
  demo: { label: "Demo mode", variant: "simulated" },
  config_required: { label: "Configuration required", variant: "outline" },
  disconnected: { label: "Disconnected", variant: "neutral" },
  error: { label: "Error", variant: "danger" },
};

export const integrationStatus = (status: string) =>
  INTEGRATION_STATUS[status] ?? { label: status, variant: "outline" as const };

/** What each integration is for (shown on its card). */
export const PROVIDER_DESCRIPTIONS: Record<string, string> = {
  anthropic:
    "Anthropic's Claude API for qualification, research, email drafts, the agent and email extraction. Without it, simulated fixtures are used and labeled.",
  gmail:
    "Sends approved emails to allow-listed test domains and reads one dedicated label for new leads. Read-only on the inbox.",
  google_calendar:
    "Creates, moves and cancels meetings a person confirmed, after re-checking free/busy.",
  hubspot:
    "Creates or updates contacts and companies for hot and warm leads with a private app token.",
  n8n: "Optional orchestrator: n8n sequences the jobs and calls the app for every step; the app records each run.",
};

export const INTEGRATION_DOCS_URL =
  "https://github.com/TadeoCorrea2540/LeadPilotAI/blob/main/docs/integrations.md";

/** Anchor in docs/integrations.md for each provider. */
export const PROVIDER_DOCS_ANCHOR: Record<string, string> = {
  anthropic: "ai-provider-claude",
  gmail: "gmail",
  google_calendar: "google-calendar",
  hubspot: "hubspot",
  n8n: "n8n",
};
