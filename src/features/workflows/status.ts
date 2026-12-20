import type { BadgeVariant } from "@/components/ui/badge";

export const RUN_STATUS: Record<string, { label: string; variant: BadgeVariant }> = {
  running: { label: "Running", variant: "info" },
  succeeded: { label: "Succeeded", variant: "success" },
  failed: { label: "Failed", variant: "danger" },
  needs_review: { label: "Needs review", variant: "warning" },
  cancelled: { label: "Cancelled", variant: "neutral" },
};

export const runStatus = (status: string) =>
  RUN_STATUS[status] ?? { label: status, variant: "outline" as const };

export const TRIGGER_LABEL: Record<string, string> = {
  webhook: "Webhook",
  manual: "Manual",
  schedule: "Schedule",
  system: "Automatic",
  retry: "Retry",
};

/** Background job types in plain words (the recovery queue). */
export const JOB_TYPE_LABEL: Record<string, string> = {
  "lead.qualify": "Lead qualification",
  "ai.email_draft": "Email draft",
  "email.send": "Email send",
  "crm.sync": "HubSpot sync",
  "calendar.create": "Meeting booking",
  "calendar.update": "Meeting reschedule",
  "calendar.cancel": "Meeting cancellation",
  "gmail.ingest": "Inbox check",
  "integration.test": "Connection test",
  "recovery.sweep": "Recovery pass",
};

export const JOB_STATE: Record<string, { label: string; variant: BadgeVariant; hint: string }> = {
  failed: {
    label: "Failed",
    variant: "danger",
    hint: "Stopped on an error that retrying won't fix, or a step that is never repeated.",
  },
  dead: {
    label: "Out of retries",
    variant: "danger",
    hint: "Failed on temporary errors every time it was tried.",
  },
  needs_review: {
    label: "Needs a person",
    variant: "warning",
    hint: "The outcome is unclear (it may have happened); check before doing it again.",
  },
};
