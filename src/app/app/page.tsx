import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { DataTable, HorizontalBars, SplitBar } from "@/features/dashboard/bars";
import { ChartCard } from "@/features/dashboard/chart-card";
import { AcquisitionChart, ScoreChart } from "@/features/dashboard/lazy-charts";
import { WARM_THRESHOLD } from "@/lib/scoring";
import { share } from "@/features/dashboard/format";
import { KpiTile } from "@/features/dashboard/kpi-tile";
import {
  IntegrationHealthPanel,
  MeetingsPanel,
  PendingActionsPanel,
  RecentLeadsPanel,
  RecommendationsPanel,
  WorkflowActivityPanel,
} from "@/features/dashboard/panels";
import { PendingRegion, RangeFilter, RangeProvider } from "@/features/dashboard/range-filter";
import { labelOf, SOURCE_LABELS } from "@/features/leads/labels";
import { requireMember, type Ctx } from "@/lib/auth/session";
import {
  comparisonLabel,
  dateInZone,
  formatDay,
  periodLabel,
  type Period,
} from "@/lib/analytics/period";
import {
  getDashboardActivity,
  getDashboardAnalytics,
  resolvePeriod,
} from "@/services/analytics/dashboard";

export const metadata: Metadata = { title: "Overview" };

type Props = {
  searchParams: Promise<{
    range?: string | string[];
    from?: string | string[];
    to?: string | string[];
  }>;
};

export default function OverviewPage({ searchParams }: Props) {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <Overview searchParams={searchParams} />
    </Suspense>
  );
}

async function Overview({ searchParams }: Props) {
  const ctx = await requireMember("data.view");
  const { period, notice } = await resolvePeriod(ctx, await searchParams);
  const today = dateInZone(new Date(), period.timeZone);
  const dates =
    period.key === "custom"
      ? periodLabel(period)
      : `${formatDay(period.fromDate)} – ${formatDay(period.toDate)}`;

  return (
    <div className="grid gap-6" data-workspace-id={ctx.workspace.id}>
      <PageHeader
        className="mb-0"
        title={ctx.workspace.name}
        description="Pipeline health and automation activity at a glance."
        actions={ctx.isDemo ? <Badge variant="simulated">Demo data</Badge> : null}
      />
      <RangeProvider>
        <div className="grid gap-4">
          <RangeFilter
            key={`${period.key}-${period.fromDate}-${period.toDate}`}
            current={period.key}
            fromDate={period.fromDate}
            toDate={period.toDate}
            today={today}
            summary={`${dates} · times in ${period.timeZone}`}
          />
          {notice ? (
            <p
              role="status"
              className="rounded-md border border-warning/30 bg-warning-subtle px-3 py-2 text-sm text-warning-strong"
            >
              {notice}
            </p>
          ) : null}
          <PendingRegion>
            <Suspense fallback={<AnalyticsSkeleton />}>
              <Analytics ctx={ctx} period={period} />
            </Suspense>
          </PendingRegion>
        </div>
      </RangeProvider>
      <Suspense fallback={<ActivitySkeleton />}>
        <Activity ctx={ctx} timeZone={period.timeZone} />
      </Suspense>
    </div>
  );
}

const BUCKET_NOUN = { day: "day", week: "week", month: "month" } as const;

async function Analytics({ ctx, period }: { ctx: Ctx; period: Period }) {
  const data = await getDashboardAnalytics(ctx, period);
  const received = data.split.total;
  const scored = data.scores.reduce((s, b) => s + b.count, 0);
  const noLeads = (
    <p className="py-10 text-center text-sm text-muted-foreground">
      No leads received in this period.
    </p>
  );
  // "last 30 days" mid-sentence; custom ranges keep their month names.
  const label = period.key === "custom" ? periodLabel(period) : periodLabel(period).toLowerCase();

  return (
    <div className="grid gap-4">
      <section aria-label="Key numbers" className="grid gap-2">
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">
          {data.kpis.map((kpi) => (
            <KpiTile key={kpi.key} kpi={kpi} against={comparisonLabel(period)} />
          ))}
        </dl>
        {ctx.isDemo || data.simulatedScores || data.truncated ? (
          <p className="text-xs text-muted-foreground">
            {ctx.isDemo ? "Demo data: fictional leads and activity. " : ""}
            {data.simulatedScores
              ? "Scores come from the simulated AI provider, not a live model. "
              : ""}
            {data.truncated
              ? "This period has more rows than the dashboard reads at once; numbers may be incomplete."
              : ""}
          </p>
        ) : null}
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <ChartCard
          id="acquisition"
          className="lg:col-span-2"
          title="Lead acquisition"
          description={`Leads received per ${BUCKET_NOUN[period.bucket]}, ${label}.`}
          empty={received ? undefined : noLeads}
          chart={<AcquisitionChart data={data.acquisition} />}
          table={
            <DataTable
              caption="Leads received per period"
              columns={[
                period.bucket === "day" ? "Day" : period.bucket === "week" ? "Week" : "Month",
                "Leads",
                "Qualified",
              ]}
              rows={data.acquisition.map((p) => [p.label, p.leads, p.qualified])}
            />
          }
        />
        <ChartCard
          id="qualification"
          title="Qualified vs not"
          description={`${received} lead${received === 1 ? "" : "s"} received, by current qualification.`}
          empty={received ? undefined : noLeads}
          chart={<SplitBar parts={data.split.parts} total={received} />}
          table={
            <DataTable
              caption="Leads by qualification"
              columns={["Qualification", "Leads", "Share"]}
              rows={data.split.parts.map((p) => [p.label, p.count, share(p.share)])}
            />
          }
        />
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <ChartCard
          id="funnel"
          title="Conversion funnel"
          description="How far this period's leads have got, counting lost leads at the furthest stage they reached."
          empty={received ? undefined : noLeads}
          chart={
            <HorizontalBars
              rows={data.funnel.map((s) => ({
                key: s.stage,
                label: s.label,
                sub: s.fromPrevious === null ? undefined : `${share(s.fromPrevious)} of previous`,
                value: s.count,
              }))}
            />
          }
          table={
            <DataTable
              caption="Conversion funnel"
              columns={["Stage", "Leads", "Of previous step", "Of received"]}
              rows={data.funnel.map((s) => [
                s.label,
                s.count,
                s.fromPrevious === null ? "—" : share(s.fromPrevious),
                share(s.ofTotal),
              ])}
            />
          }
        />
        <ChartCard
          id="sources"
          title="Lead sources"
          description="Where this period's leads came from."
          empty={received ? undefined : noLeads}
          chart={
            <HorizontalBars
              rows={data.sources.map((s) => ({
                key: s.source,
                label: labelOf(SOURCE_LABELS, s.source),
                sub: share(s.share),
                value: s.count,
              }))}
            />
          }
          table={
            <DataTable
              caption="Leads by source"
              columns={["Source", "Leads", "Share"]}
              rows={data.sources.map((s) => [
                labelOf(SOURCE_LABELS, s.source),
                s.count,
                share(s.share),
              ])}
            />
          }
        />
        <ChartCard
          id="scores"
          className="md:col-span-2 xl:col-span-1"
          title="Score distribution"
          description={`${scored} scored lead${scored === 1 ? "" : "s"} by AI score.`}
          empty={
            scored ? undefined : (
              <p className="py-10 text-center text-sm text-muted-foreground">
                No scored leads in this period.
              </p>
            )
          }
          chart={<ScoreChart data={data.scores} />}
          table={
            <DataTable
              caption="Leads by score"
              columns={["Score", "Leads"]}
              rows={data.scores.map((b) => [b.label, b.count])}
            />
          }
          footer={
            scored ? (
              <ul
                aria-label="Legend"
                className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"
              >
                <li className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-xs bg-chart-1" aria-hidden />
                  {WARM_THRESHOLD}–100 · Warm or Hot
                </li>
                <li className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-xs bg-chart-axis" aria-hidden />
                  Below {WARM_THRESHOLD} · Cold
                </li>
              </ul>
            ) : null
          }
        />
      </div>
    </div>
  );
}

async function Activity({ ctx, timeZone }: { ctx: Ctx; timeZone: string }) {
  const activity = await getDashboardActivity(ctx);
  return (
    <section aria-label="Activity" className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
      <PendingActionsPanel pending={activity.pending} />
      <RecommendationsPanel items={activity.recommendations} />
      <MeetingsPanel meetings={activity.meetings} timeZone={timeZone} />
      <RecentLeadsPanel leads={activity.recentLeads} />
      <WorkflowActivityPanel runs={activity.runs} />
      <IntegrationHealthPanel integrations={activity.integrations} />
    </section>
  );
}

function AnalyticsSkeleton() {
  return (
    <div className="grid gap-4" role="status" aria-busy aria-label="Loading dashboard numbers">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-80 lg:col-span-2" />
        <Skeleton className="h-80" />
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-80" />
        ))}
      </div>
    </div>
  );
}

function ActivitySkeleton() {
  return (
    <div
      className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3"
      role="status"
      aria-busy
      aria-label="Loading activity"
    >
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-72" />
      ))}
    </div>
  );
}

function OverviewSkeleton() {
  return (
    <div className="grid gap-6" role="status" aria-busy aria-label="Loading overview">
      <div className="grid gap-2">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <Skeleton className="h-8 w-80 max-w-full" />
      <AnalyticsSkeleton />
    </div>
  );
}
