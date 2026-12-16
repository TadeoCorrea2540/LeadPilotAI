import type { Metadata } from "next";
import { Suspense } from "react";
import { Building2, Inbox, MailCheck } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { requireMember } from "@/lib/auth/session";
import { getWorkspaceOverview } from "@/services/workspace/workspaces";

export const metadata: Metadata = { title: "Overview" };

// The full sales-ops dashboard (KPIs, charts, activity) lands in M8.
export default function OverviewPage() {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <Overview />
    </Suspense>
  );
}

async function Overview() {
  const ctx = await requireMember("data.view");
  const overview = await getWorkspaceOverview(ctx);
  const stats = [
    { label: "Active leads", value: overview.leads, icon: Inbox },
    { label: "Companies", value: overview.companies, icon: Building2 },
    { label: "Drafts awaiting approval", value: overview.pendingApprovals, icon: MailCheck },
  ];
  return (
    <div data-workspace-id={ctx.workspace.id}>
      <PageHeader
        title={ctx.workspace.name}
        description="Pipeline health and automation activity at a glance."
        actions={ctx.isDemo ? <Badge variant="simulated">Demo data</Badge> : null}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        {stats.map(({ label, value, icon: Icon }) => (
          <Card key={label}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <Icon className="size-4" aria-hidden />
                {label}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-3xl font-semibold tabular-nums" data-stat={label}>
                {value.toLocaleString("en-US")}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>
      <p className="mt-6 text-sm text-muted-foreground">
        The full dashboard — KPIs, score distribution, pipeline funnel and automation health — is
        being built in milestone M8.
      </p>
    </div>
  );
}

function OverviewSkeleton() {
  return (
    <div className="grid gap-6" aria-busy aria-label="Loading overview">
      <Skeleton className="h-8 w-56" />
      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-28 w-full" />
        ))}
      </div>
    </div>
  );
}
