import type { Metadata } from "next";
import { SectionPlaceholder } from "@/features/shell/section-placeholder";

export const metadata: Metadata = { title: "AI Agent" };

export default function Page() {
  return (
    <SectionPlaceholder
      href="/app/agent"
      milestone="M12"
      features={[
        "Ask questions about your leads and pipeline in plain language",
        "Run qualification and research on demand",
        "Every tool call shown with its inputs and results",
      ]}
    />
  );
}
