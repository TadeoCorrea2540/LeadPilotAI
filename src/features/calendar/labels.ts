import type { BadgeVariant } from "@/components/ui/badge";

export const MEETING_STATUS: Record<string, { label: string; variant: BadgeVariant }> = {
  proposed: { label: "Booking…", variant: "info" },
  confirmed: { label: "Booked", variant: "success" },
  rescheduled: { label: "Rescheduled", variant: "success" },
  needs_review: { label: "Needs review", variant: "warning" },
  cancelled: { label: "Cancelled", variant: "neutral" },
  failed: { label: "Not booked", variant: "danger" },
};

export type CalendarMode = "demo" | "simulated" | "google";

/** What booking does in this workspace, said plainly. */
export const MODE_NOTE: Record<CalendarMode, string> = {
  demo: "Simulated in the demo: no calendar event is created and nobody is invited.",
  simulated: "Simulated: Google Calendar isn't enabled, so no real event is created.",
  google:
    "Creates the event in Google Calendar. The lead is invited only if their email domain is on the allow-list.",
};

/** Status dot colors (status hues only; never series colors). */
export const MEETING_DOT: Record<string, string> = {
  proposed: "bg-info",
  confirmed: "bg-success",
  rescheduled: "bg-success",
  needs_review: "bg-warning",
  cancelled: "bg-muted-foreground",
  failed: "bg-danger",
};
