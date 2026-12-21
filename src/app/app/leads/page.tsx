import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Plus, Upload } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { LeadsTable } from "@/features/leads/leads-table";
import { requireMember } from "@/lib/auth/session";
import { cn } from "@/lib/utils";
import { listLeads } from "@/services/leads/leads";

export const metadata: Metadata = { title: "Leads" };

type Props = { searchParams: Promise<{ view?: string | string[] }> };

export default function LeadsPage({ searchParams }: Props) {
  return (
    <Suspense fallback={<LeadsSkeleton />}>
      <Leads searchParams={searchParams} />
    </Suspense>
  );
}

async function Leads({ searchParams }: Props) {
  const view = (await searchParams).view === "archived" ? "archived" : "active";
  const ctx = await requireMember("data.view");
  const rows = await listLeads(ctx, { archived: view === "archived" });
  const canWrite = ctx.can("leads.write");
  return (
    <div>
      <PageHeader
        title="Leads"
        description="Every inbound lead, its AI qualification and where it stands."
        actions={
          <>
            {ctx.isDemo ? <Badge variant="simulated">Demo data</Badge> : null}
            {canWrite ? (
              <Button asChild variant="outline">
                <Link href="/app/leads/import">
                  <Upload aria-hidden />
                  Import
                </Link>
              </Button>
            ) : null}
            {canWrite ? (
              <Button asChild>
                <Link href="/app/leads/new">
                  <Plus aria-hidden />
                  New lead
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      <nav aria-label="Lead views" className="mb-4 flex gap-1 border-b border-border">
        {(["active", "archived"] as const).map((v) => (
          <Link
            key={v}
            href={v === "active" ? "/app/leads" : "/app/leads?view=archived"}
            aria-current={view === v ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors",
              view === v
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {v === "active" ? "Active" : "Archived"}
          </Link>
        ))}
      </nav>
      <LeadsTable
        key={view}
        rows={rows}
        view={view}
        canWrite={canWrite}
        canExport={ctx.can("data.export")}
      />
    </div>
  );
}

function LeadsSkeleton() {
  return (
    <div className="grid gap-4" role="status" aria-busy aria-label="Loading leads">
      <div className="flex items-end justify-between">
        <div className="grid gap-2">
          <Skeleton className="h-8 w-32" />
          <Skeleton className="h-4 w-72" />
        </div>
        <Skeleton className="h-9 w-28" />
      </div>
      <Skeleton className="h-9 w-48" />
      <div className="flex gap-2">
        <Skeleton className="h-9 flex-1" />
        <Skeleton className="h-9 w-40" />
        <Skeleton className="h-9 w-40" />
      </div>
      <Skeleton className="h-[28rem] w-full" />
    </div>
  );
}
