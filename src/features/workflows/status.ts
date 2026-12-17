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
