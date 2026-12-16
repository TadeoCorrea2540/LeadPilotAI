import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { LeadForm } from "@/features/leads/lead-form";
import { requireMember } from "@/lib/auth/session";
import { createLeadAction } from "../actions";

export const metadata: Metadata = { title: "New lead" };

export default function NewLeadPage() {
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="New lead"
        description="Add a lead by hand. Duplicates are detected by email."
      />
      <Card>
        <CardContent>
          <Suspense fallback={<Skeleton className="h-[36rem] w-full" />}>
            <NewLeadForm />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  );
}

async function NewLeadForm() {
  const ctx = await requireMember("leads.write");
  return <LeadForm action={createLeadAction} mode="create" canQualify={ctx.can("ai.run")} />;
}
