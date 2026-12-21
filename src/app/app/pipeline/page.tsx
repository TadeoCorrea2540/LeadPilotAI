import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { KanbanSquare, Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { StatTile } from "@/components/stat-tile";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { count, share } from "@/features/dashboard/format";
import { PipelineBoard } from "@/features/pipeline/pipeline-board";
import { requireMember } from "@/lib/auth/session";
import { PIPELINE_STAGES } from "@/lib/pipeline/stages";
import { getPipelineBoard } from "@/services/pipeline/pipeline";

export const metadata: Metadata = { title: "Pipeline" };

export default function PipelinePage() {
  return (
    <Suspense fallback={<PipelineSkeleton />}>
      <Pipeline />
    </Suspense>
  );
}

async function Pipeline() {
  const ctx = await requireMember("data.view");
  const { leads, stats, truncated } = await getPipelineBoard(ctx);
  const canMove = ctx.can("pipeline.move");
  const days = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "day" : "days"}`;

  return (
    <div>
      <PageHeader
        title="Pipeline"
        description="Where each lead stands in the sales process. The AI qualification is shown on each card but never changes when a lead moves."
        actions={ctx.isDemo ? <Badge variant="simulated">Demo data</Badge> : null}
      />

      {leads.length === 0 ? (
        <Empty className="border border-border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <KanbanSquare aria-hidden />
            </EmptyMedia>
            <EmptyTitle>No leads in the pipeline</EmptyTitle>
            <EmptyDescription>
              New leads start in the New column. Add one by hand or connect a form.
            </EmptyDescription>
          </EmptyHeader>
          {ctx.can("leads.write") ? (
            <EmptyContent>
              <Button asChild>
                <Link href="/app/leads/new">
                  <Plus aria-hidden />
                  New lead
                </Link>
              </Button>
            </EmptyContent>
          ) : null}
        </Empty>
      ) : (
        <div className="grid gap-6">
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5" data-pipeline-stats>
            <StatTile label="Open" value={count(stats.open)} hint="Not won or lost yet" />
            <StatTile label="Won" value={count(stats.won)} hint={`${count(stats.lost)} lost`} />
            <StatTile
              label="Win rate"
              value={stats.winRate === null ? "—" : share(stats.winRate)}
              hint={stats.winRate === null ? "Nothing closed yet" : "Won ÷ (won + lost)"}
            />
            <StatTile
              label="Median time to win"
              value={stats.medianDaysToWin === null ? "—" : days(stats.medianDaysToWin)}
              hint={stats.medianDaysToWin === null ? "No moves to Won yet" : "From arrival to Won"}
            />
            <StatTile
              label="Moves this week"
              value={count(stats.movesLast7Days)}
              hint="Stage changes, last 7 days"
              className="col-span-2 md:col-span-1"
            />
          </dl>

          {canMove ? null : (
            <p role="note" className="text-sm text-muted-foreground">
              Your role can view the pipeline but not move leads.
            </p>
          )}
          {truncated ? (
            <p role="note" className="text-sm text-muted-foreground">
              Showing the 2,000 most recent leads.
            </p>
          ) : null}

          <PipelineBoard leads={leads} canMove={canMove} now={new Date().toISOString()} />
        </div>
      )}
    </div>
  );
}

function PipelineSkeleton() {
  return (
    <div className="grid gap-6" role="status" aria-busy aria-label="Loading pipeline">
      <div className="grid gap-2">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <div className="flex gap-3 overflow-hidden">
        {PIPELINE_STAGES.map((stage) => (
          <Skeleton key={stage} className="h-96 w-[min(80vw,18rem)] shrink-0 lg:w-auto lg:flex-1" />
        ))}
      </div>
    </div>
  );
}
