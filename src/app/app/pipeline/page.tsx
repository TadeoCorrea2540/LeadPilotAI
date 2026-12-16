import type { Metadata } from "next";
import { SectionPlaceholder } from "@/features/shell/section-placeholder";

export const metadata: Metadata = { title: "Pipeline" };

export default function Page() {
  return (
    <SectionPlaceholder
      href="/app/pipeline"
      milestone="M9"
      features={[
        "Kanban board across the seven pipeline stages",
        "Drag and drop with an audit trail of every move",
        "Stage totals and conversion between stages",
      ]}
    />
  );
}
