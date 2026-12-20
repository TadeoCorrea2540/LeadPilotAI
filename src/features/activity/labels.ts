import type { BadgeVariant } from "@/components/ui/badge";

/** Audit actions in plain words ("<actor> <label>"). Unknown actions fall back to the raw name. */
export const ACTION_LABELS: Record<string, string> = {
  "lead.create": "created a lead",
  "lead.update": "edited a lead",
  "lead.archive": "archived a lead",
  "lead.restore": "restored a lead",
  "lead.import": "imported leads from a CSV file",
  "lead.stage_changed": "moved a lead to another stage",
  "lead.crm_sync": "queued a CRM sync",
  "score.override": "overrode a lead score",
  "email.draft_requested": "asked for an email draft",
  "email.draft_regenerate_requested": "asked for a new draft",
  "email.draft_edited": "edited an email draft",
  "email.draft_approved": "approved an email draft",
  "email.draft_rejected": "rejected an email draft",
  "email.send_requested": "approved sending an email",
  "email.delivery_confirmed": "confirmed an email was delivered",
  "email.delivery_not_sent": "marked an email as not sent",
  "appointment.reschedule": "rescheduled a meeting",
  "appointment.cancel": "cancelled a meeting",
  "appointment.resolve": "resolved a meeting that needed review",
  "agent.conversation_deleted": "deleted an agent conversation",
  "webhook.key_revealed": "revealed the lead webhook key",
  "workspace.email_settings_updated": "updated the email settings",
  "integration.test_requested": "requested a connection test",
  "integration.tested": "recorded a connection test",
  "job.retry_requested": "retried a failed job",
  "job.dismissed": "dismissed a failed job",
};

export const actionLabel = (action: string) => ACTION_LABELS[action] ?? action;

export const ACTOR_LABELS: Record<string, string> = {
  user: "Person",
  system: "System",
  webhook: "Webhook",
  n8n: "n8n",
};

export const KIND_LABELS = { all: "All", audit: "Audit trail", runs: "Workflow runs" } as const;

export const RUN_STATUS: Record<string, { label: string; variant: BadgeVariant }> = {
  running: { label: "Running", variant: "info" },
  succeeded: { label: "Succeeded", variant: "success" },
  failed: { label: "Failed", variant: "danger" },
  needs_review: { label: "Needs review", variant: "warning" },
  cancelled: { label: "Cancelled", variant: "neutral" },
};

export const TRIGGER_LABELS: Record<string, string> = {
  webhook: "webhook",
  manual: "a person",
  schedule: "schedule",
  system: "system",
  retry: "retry",
};
