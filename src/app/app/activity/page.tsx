import type { Metadata } from "next";
import { SectionPlaceholder } from "@/features/shell/section-placeholder";

export const metadata: Metadata = { title: "Activity Logs" };

export default function Page() {
  return (
    <SectionPlaceholder
      href="/app/activity"
      milestone="M17"
      features={[
        "Audit trail of user and automated actions",
        "Filters by actor, entity and date",
        "Export for review",
      ]}
    />
  );
}
