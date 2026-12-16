import type { Metadata } from "next";
import { SectionPlaceholder } from "@/features/shell/section-placeholder";

export const metadata: Metadata = { title: "Calendar" };

export default function Page() {
  return (
    <SectionPlaceholder
      href="/app/calendar"
      milestone="M15"
      features={[
        "Proposed and confirmed meetings with qualified leads",
        "Conflict-free booking with idempotent retries",
        "Google Calendar sync (simulated in demo)",
      ]}
    />
  );
}
