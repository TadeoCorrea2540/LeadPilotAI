import type { Metadata } from "next";
import { SectionPlaceholder } from "@/features/shell/section-placeholder";

export const metadata: Metadata = { title: "Workflows" };

export default function Page() {
  return (
    <SectionPlaceholder
      href="/app/workflows"
      milestone="M7"
      features={[
        "Visual map of each automation (React Flow)",
        "Run history with per-step status, timing and errors",
        "Retry failed runs safely",
      ]}
    />
  );
}
