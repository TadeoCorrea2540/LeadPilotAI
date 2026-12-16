import type { Metadata } from "next";
import { SectionPlaceholder } from "@/features/shell/section-placeholder";

export const metadata: Metadata = { title: "Leads" };

export default function Page() {
  return (
    <SectionPlaceholder
      href="/app/leads"
      milestone="M5"
      features={[
        "Searchable, sortable table with filters, bulk actions and CSV export",
        "Lead detail with AI score breakdown, evidence and next action",
        "Manual lead creation with duplicate detection",
      ]}
    />
  );
}
