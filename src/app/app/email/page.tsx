import type { Metadata } from "next";
import { SectionPlaceholder } from "@/features/shell/section-placeholder";

export const metadata: Metadata = { title: "Email Center" };

export default function Page() {
  return (
    <SectionPlaceholder
      href="/app/email"
      milestone="M6"
      features={[
        "AI-drafted follow-ups grouped by status",
        "Edit, approve or reject — nothing is sent without approval",
        "Version history tied to each approval",
      ]}
    />
  );
}
