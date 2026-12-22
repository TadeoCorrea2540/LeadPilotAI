import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { RelativeTime } from "@/components/relative-time";
import { StatTile } from "@/components/stat-tile";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { CATEGORY_META } from "@/features/workflows/categories";
import { CategoryLegend } from "@/features/workflows/category-legend";
import { percent } from "@/features/workflows/format";
import { runStatus } from "@/features/workflows/status";
import { requireMember } from "@/lib/auth/session";
import { serverEnv } from "@/lib/env/server";
import { orchestratedByN8n } from "@/lib/workflows/catalog";
import { formatDuration } from "@/lib/workflows/stats";
import { cn } from "@/lib/utils";
import {
  STATS_WINDOW_DAYS,
  getWorkflowOverview,
  type WorkflowOverviewItem,
} from "@/services/workflows/workflows";

export const metadata: Metadata = { title: "Workflows" };

export default function WorkflowsPage() {
  return (
    <Suspense fallback={<WorkflowsSkeleton />}>
      <WorkflowsOverview />
    </Suspense>
  );
}

async function WorkflowsOverview() {
  const ctx = await requireMember("data.view");
  const items = await getWorkflowOverview(ctx);
  const totals = items.reduce(
    (acc, i) => ({
      runs: acc.runs + i.summary.runs,
      succeeded: acc.succeeded + i.summary.succeeded,
      finished: acc.finished + i.summary.runs - i.summary.running,
      review: acc.review + i.summary.needsReview,
      failed: acc.failed + i.summary.failed,
      simulated: acc.simulated + i.simulatedRuns,
    }),
    { runs: 0, succeeded: 0, finished: 0, review: 0, failed: 0, simulated: 0 },
  );

  return (
    <div>
      <PageHeader
        title="Workflows"
        description="Every automation, step by step, with what actually happened when it ran."
        actions={ctx.isDemo ? <Badge variant="simulated">Demo data</Badge> : null}
      />
      <dl className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label={`Runs, last ${STATS_WINDOW_DAYS} days`}
          value={totals.runs.toLocaleString("en-US")}
          hint={
            totals.simulated ? `${totals.simulated.toLocaleString("en-US")} simulated` : "All live"
          }
        />
        <StatTile
          label="Success rate"
          value={percent(totals.finished ? totals.succeeded / totals.finished : null)}
          hint="Of finished runs"
        />
        <StatTile label="Needs review" value={totals.review} hint="Waiting for a person" />
        <StatTile label="Failed" value={totals.failed} hint="Stopped with an error" />
      </dl>

      <CategoryLegend className="mb-4" />

      <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {items.map((item) => (
          <WorkflowCard key={item.workflow.key} item={item} />
        ))}
      </ul>
    </div>
  );
}

function WorkflowCard({ item }: { item: WorkflowOverviewItem }) {
  const { workflow, summary } = item;
  const impl = workflow.implementation;
  const last = summary.lastRun ? runStatus(summary.lastRun.status) : null;
  return (
    <li>
      <Link
        href={`/app/workflows/${workflow.key}`}
        className="grid h-full grid-cols-1 gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:border-border-strong"
        data-workflow={workflow.key}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2">
            <span className="grid size-7 shrink-0 place-items-center rounded-md border border-border font-mono text-xs font-semibold">
              {workflow.code}
            </span>
            <h2 className="min-w-0 text-base leading-snug font-semibold">{workflow.name}</h2>
          </div>
          {impl.kind === "app" ? (
            <Badge variant="outline">
              {orchestratedByN8n(workflow, serverEnv().ORCHESTRATOR_DRIVER)
                ? "Orchestrated by n8n"
                : "Runs in the app"}
            </Badge>
          ) : (
            <Badge variant="neutral">Planned · {impl.milestone}</Badge>
          )}
        </div>
        <p className="text-sm text-muted-foreground">{workflow.summary}</p>
        <ol className="flex flex-wrap items-center gap-1" aria-label="Steps">
          {workflow.nodes.map((n) => {
            const meta = CATEGORY_META[n.category];
            return (
              <li
                key={n.id}
                title={`${meta.label}: ${n.label}`}
                className="grid size-6 place-items-center rounded-md border border-border bg-muted/40"
              >
                <meta.Icon className={cn("size-3.5", meta.icon)} aria-hidden />
                <span className="sr-only">
                  {meta.label}: {n.label}
                </span>
              </li>
            );
          })}
        </ol>
        <dl className="mt-auto grid grid-cols-3 gap-2 border-t border-border pt-3 text-sm">
          <div>
            <dt className="text-xs text-muted-foreground">Runs ({STATS_WINDOW_DAYS} d)</dt>
            <dd className="font-medium tabular-nums">{summary.runs}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Success</dt>
            <dd className="font-medium tabular-nums">{percent(summary.successRate)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Avg duration</dt>
            <dd className="font-medium tabular-nums">{formatDuration(summary.avgMs)}</dd>
          </div>
        </dl>
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          {summary.lastRun && last ? (
            <>
              Last run <RelativeTime iso={summary.lastRun.startedAt} />
              <Badge variant={last.variant} dot>
                {last.label}
              </Badge>
            </>
          ) : (
            <span>{impl.kind === "planned" ? impl.note : "No runs yet in this workspace."}</span>
          )}
          {item.simulatedRuns ? <Badge variant="simulated">Simulated</Badge> : null}
        </p>
      </Link>
    </li>
  );
}

function WorkflowsSkeleton() {
  return (
    <div className="grid gap-6" role="status" aria-busy aria-label="Loading workflows">
      <div className="grid gap-2">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-60" />
        ))}
      </div>
    </div>
  );
}
