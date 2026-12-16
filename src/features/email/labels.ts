import type { BadgeVariant } from "@/components/ui/badge";

export const DRAFT_STATUS_META: Record<
  string,
  { label: string; variant: BadgeVariant; description: string }
> = {
  pending_approval: {
    label: "Pending approval",
    variant: "warning",
    description: "Waiting for a person to approve this exact version.",
  },
  approved: {
    label: "Approved",
    variant: "info",
    description: "This version is approved for the recipient shown. Send when ready.",
  },
  sending: { label: "Sending", variant: "info", description: "Delivery in progress." },
  sent: { label: "Sent", variant: "success", description: "Delivered to the provider." },
  rejected: { label: "Rejected", variant: "neutral", description: "Not to be sent as written." },
  failed: { label: "Failed", variant: "danger", description: "The provider refused the send." },
  delivery_unknown: {
    label: "Delivery unknown",
    variant: "warning",
    description: "The send may or may not have gone out. A person must confirm.",
  },
};

/** A simulated send is never shown as plainly "Sent". */
export const draftStatusMeta = (status: string, deliveryProvider?: string | null) =>
  status === "sent" && deliveryProvider === "simulated"
    ? {
        label: "Sent (simulated)",
        variant: "simulated" as const,
        description: "Recorded as sent; nothing was transmitted.",
      }
    : (DRAFT_STATUS_META[status] ?? {
        label: status,
        variant: "outline" as const,
        description: "",
      });
