import type { BadgeVariant } from "@/components/ui/badge";

/** What happened to an inbound email. */
export const INBOUND_STATUS: Record<string, { label: string; variant: BadgeVariant }> = {
  created: { label: "New lead", variant: "success" },
  duplicate: { label: "Duplicate", variant: "neutral" },
  not_a_lead: { label: "Not a lead", variant: "neutral" },
  failed: { label: "Unusable", variant: "warning" },
};

/** CSV preview row outcome. */
export const CSV_ROW_STATUS: Record<string, { label: string; variant: BadgeVariant }> = {
  valid: { label: "Ready", variant: "success" },
  invalid: { label: "Invalid", variant: "danger" },
  duplicate_in_file: { label: "Repeated", variant: "neutral" },
  existing: { label: "Already a lead", variant: "neutral" },
};

export type InboxMode = "demo" | "gmail" | "not_configured";

export const INBOX_MODE_NOTE: Record<InboxMode, string> = {
  demo: "Simulated in the demo: reads a fictional sample inbox, never a real mailbox.",
  gmail:
    "Reads this Gmail label (read-only). Each message is processed once; AI extracts the sender's details and non-inquiries are skipped.",
  not_configured:
    "Gmail ingestion isn't set up for this workspace. It reads one label of one mailbox and is enabled per workspace on the server.",
};

/** Header row of the downloadable template (aliases are accepted too). */
export const CSV_TEMPLATE =
  "Name,Email,Company,Website,Job title,Phone,Budget,Urgency,Message\n" +
  'Dana Reyes,dana@northwind.example,Northwind,northwind.example,Head of Sales,+1 555 0100,"$1,500/month",medium,Wants a demo next month\n';
