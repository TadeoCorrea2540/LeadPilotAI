import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { LeadForm } from "@/features/leads/lead-form";
import { requireMember } from "@/lib/auth/session";
import { AppError } from "@/lib/db/errors";
import { getLeadDetail } from "@/services/leads/detail";
import { updateLeadAction } from "../../actions";

export const metadata: Metadata = { title: "Edit lead" };

type Props = { params: Promise<{ id: string }> };

export default function EditLeadPage({ params }: Props) {
  return (
    <div className="mx-auto max-w-3xl">
      <Suspense fallback={<Skeleton className="h-[40rem] w-full" />}>
        <EditLead params={params} />
      </Suspense>
    </div>
  );
}

async function EditLead({ params }: Props) {
  const { id } = await params;
  const ctx = await requireMember("leads.write");
  const lead = await getLeadDetail(ctx, id).catch((error) => {
    if (error instanceof AppError && (error.kind === "not_found" || error.kind === "invalid_input"))
      notFound();
    throw error;
  });
  if (lead.archivedAt) notFound();
  return (
    <>
      <PageHeader
        title={`Edit ${lead.fullName}`}
        description="Changes are recorded in the audit log."
      />
      <Card>
        <CardContent>
          <LeadForm
            action={updateLeadAction.bind(null, lead.id)}
            mode="edit"
            canQualify={false}
            initial={{
              fullName: lead.fullName,
              email: lead.email,
              jobTitle: lead.jobTitle ?? "",
              phone: lead.phone ?? "",
              companyName: lead.companyName ?? "",
              website: lead.company?.domain ?? "",
              message: lead.message ?? "",
              budget: lead.budget ?? "",
              urgency: lead.urgency,
            }}
          />
        </CardContent>
      </Card>
    </>
  );
}
