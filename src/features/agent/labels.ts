import type { BadgeVariant } from "@/components/ui/badge";

export const TOOL_LABELS: Record<string, string> = {
  list_leads: "List leads",
  get_lead: "Read lead",
  get_assessment: "Read assessment",
  pipeline_stats: "Pipeline stats",
  draft_email: "Queue email draft",
  request_qualification: "Queue qualification",
};

export const TOOL_STATUS: Record<string, { label: string; variant: BadgeVariant }> = {
  succeeded: { label: "Succeeded", variant: "success" },
  failed: { label: "Failed", variant: "danger" },
  denied: { label: "Denied", variant: "warning" },
};

export const EFFECT_LABELS: Record<string, string> = {
  read: "Read only",
  draft: "Needs approval",
  enqueue: "Queues a job",
};

export const TASK_LABELS: Record<string, string> = {
  qualification: "Qualification",
  research: "Company research",
  email_draft: "Email drafts",
  agent: "Agent chat",
  extraction: "Email extraction",
};

export const AGENT_STATUS: Record<
  string,
  { label: string; variant: BadgeVariant; description: string }
> = {
  working: { label: "Working", variant: "info", description: "Background tasks are running" },
  attention: {
    label: "Needs attention",
    variant: "warning",
    description: "Items wait for a person, or a task failed",
  },
  idle: { label: "Idle", variant: "success", description: "Nothing queued or waiting" },
};
