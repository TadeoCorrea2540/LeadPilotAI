import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { PublicLeadForm } from "@/features/lead-forms/public-lead-form";
import { loadPublicLeadForm } from "@/services/lead-forms/public";

export const metadata: Metadata = {
  title: "Contact form",
  robots: { index: false, follow: false },
};

/**
 * A workspace's hosted lead form (Settings → Website form). Public: anyone with
 * the address can send it. `?embed=1` drops the page frame for the iframe that
 * the embed code places on the workspace's own site.
 */
export default function LeadFormPage({ params, searchParams }: PageProps<"/forms/[key]">) {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <LeadFormContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function LeadFormContent({
  params,
  searchParams,
}: Pick<PageProps<"/forms/[key]">, "params" | "searchParams">) {
  const [{ key }, query] = await Promise.all([params, searchParams]);
  const form = await loadPublicLeadForm(key);
  if (!form) notFound();
  const status = typeof query.status === "string" ? query.status : null;
  return (
    <PublicLeadForm
      action={`/api/webhooks/forms/${key}`}
      embed={query.embed === "1"}
      initialStatus={status}
      form={form}
    />
  );
}

function FormSkeleton() {
  return (
    <div
      role="status"
      aria-busy
      aria-label="Loading form"
      className="mx-auto grid w-full max-w-xl gap-4 p-4 sm:p-10"
    >
      <Skeleton className="h-7 w-48" />
      <Skeleton className="h-4 w-72" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-10 w-32" />
      <noscript>
        <p className="text-sm text-muted-foreground">
          This form needs JavaScript. Turn it on, or contact the company another way.
        </p>
      </noscript>
    </div>
  );
}
