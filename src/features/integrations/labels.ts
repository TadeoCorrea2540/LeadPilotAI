import type { BadgeVariant } from "@/components/ui/badge";

export const PROVIDER_LABELS: Record<string, string> = {
  hubspot: "HubSpot",
  gmail: "Gmail",
  google_calendar: "Google Calendar",
  n8n: "n8n",
  anthropic: "Anthropic (AI)",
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
  demo: { label: "Simulated", variant: "simulated" },
  config_required: { label: "Not configured", variant: "outline" },
  disconnected: { label: "Disconnected", variant: "neutral" },
  error: { label: "Error", variant: "danger" },
};

export const integrationStatus = (status: string) =>
  INTEGRATION_STATUS[status] ?? { label: status, variant: "outline" as const };
