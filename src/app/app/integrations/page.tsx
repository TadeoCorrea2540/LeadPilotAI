import type { Metadata } from "next";
import { SectionPlaceholder } from "@/features/shell/section-placeholder";

export const metadata: Metadata = { title: "Integrations" };

export default function Page() {
  return (
    <SectionPlaceholder
      href="/app/integrations"
      milestone="M17"
      features={[
        "HubSpot, Gmail, Google Calendar, n8n and AI provider status",
        "Connection tests and last sync time",
        "Demo integrations clearly labeled as simulated",
      ]}
    />
  );
}
