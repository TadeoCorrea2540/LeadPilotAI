import type { BadgeVariant } from "@/components/ui/badge";

export type QualificationKey = "unscored" | "hot" | "warm" | "cold" | "needs_review";

export const QUALIFICATION_META: Record<
  QualificationKey,
  { label: string; variant: BadgeVariant; description: string }
> = {
  hot: { label: "Hot", variant: "success", description: "Score 80–100" },
  warm: { label: "Warm", variant: "info", description: "Score 60–79" },
  cold: { label: "Cold", variant: "neutral", description: "Score below 60" },
  needs_review: {
    label: "Needs review",
    variant: "warning",
    description: "A person should check this lead",
  },
  unscored: { label: "Unscored", variant: "outline", description: "Not qualified yet" },
};

export const STAGE_LABELS: Record<string, string> = {
  new: "New",
  researching: "Researching",
  qualified: "Qualified",
  contacted: "Contacted",
  meeting_scheduled: "Meeting scheduled",
  won: "Won",
  lost: "Lost",
};

export const SOURCE_LABELS: Record<string, string> = {
  form: "Web form",
  webhook: "Webhook",
  manual: "Manual",
  gmail: "Gmail",
  csv: "CSV import",
};

export const URGENCY_LABELS: Record<string, string> = {
  unknown: "Not stated",
  low: "Low",
  medium: "Medium",
  high: "High",
};

export const CRM_LABELS: Record<string, { label: string; variant: BadgeVariant }> = {
  not_synced: { label: "Not synced", variant: "outline" },
  pending: { label: "Sync pending", variant: "info" },
  synced: { label: "Synced", variant: "success" },
  simulated: { label: "Simulated sync", variant: "simulated" },
  failed: { label: "Sync failed", variant: "danger" },
};

export const labelOf = (map: Record<string, string>, key: string) =>
  map[key] ?? key.replace(/_/g, " ");
