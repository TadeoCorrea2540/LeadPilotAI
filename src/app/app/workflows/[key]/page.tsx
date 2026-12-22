import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { SOURCE_URL } from "@/features/marketing/site-footer";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  ExternalLink,
  CircleCheck,
  CircleDashed,
  CircleX,
  History,
  LifeBuoy,
  Loader2,
  MinusCircle,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { RelativeTime } from "@/components/relative-time";
import { StatTile } from "@/components/stat-tile";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { CategoryLegend } from "@/features/workflows/category-legend";
import { percent } from "@/features/workflows/format";
import { JOB_STATE, JOB_TYPE_LABEL, TRIGGER_LABEL, runStatus } from "@/features/workflows/status";
import { RecoveryActions } from "@/features/workflows/recovery-actions";
import { WorkflowDiagram } from "@/features/workflows/workflow-diagram";
import { requireMember } from "@/lib/auth/session";
import { serverEnv } from "@/lib/env/server";
import { recordId } from "@/lib/validation/ids";
import {
  WORKFLOWS,
  isWorkflowKey,
  orchestratedByN8n,
  stepLabel,
  workflowOf,
} from "@/lib/workflows/catalog";
import { formatDuration, nodeStates } from "@/lib/workflows/stats";
import { cn } from "@/lib/utils";
import { listRecoveryQueue, type RecoveryItem } from "@/services/recovery/queue";
import {
  STATS_WINDOW_DAYS,
  getWorkflowDetail,
  type WorkflowDetail,
  type WorkflowRun,
} from "@/services/workflows/workflows";

type Props = {
  params: Promise<{ key: string }>;
  searchParams: Promise<{ run?: string | string[] }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { key } = await params;
  return { title: workflowOf(key)?.name ?? "Workflow" };
}

export default function WorkflowPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<WorkflowSkeleton />}>
      <WorkflowView params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const LINKS = Object.fromEntries(WORKFLOWS.map((w) => [w.key, w.name]));

async function WorkflowView({ params, searchParams }: Props) {
  const [{ key }, query] = await Promise.all([params, searchParams]);
  if (!isWorkflowKey(key)) notFound();
  const ctx = await requireMember("data.view");
  const runParam =
    typeof query.run === "string" && recordId.safeParse(query.run).success ? query.run : null;
  const detail = await getWorkflowDetail(ctx, key, runParam);
  const { workflow, summary, selected } = detail;
  const impl = workflow.implementation;
  const categories = [...new Set(workflow.nodes.map((n) => n.category))];

  return (
    <div className="grid gap-6" data-workflow={workflow.key}>
      <div>
        <Link
          href="/app/workflows"
          className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden />
          All workflows
        </Link>
        <PageHeader
          className="mb-0"
          title={`${workflow.code} · ${workflow.name}`}
          description={workflow.summary}
          actions={
            <>
              {ctx.isDemo ? <Badge variant="simulated">Demo data</Badge> : null}
              {impl.kind === "app" ? (
                <Badge variant="outline">
                  {orchestratedByN8n(workflow, serverEnv().ORCHESTRATOR_DRIVER)
                    ? "Orchestrated by n8n"
                    : "Runs in the app"}
                </Badge>
              ) : (
                <Badge variant="neutral">Planned · {impl.milestone}</Badge>
              )}
            </>
          }
        />
      </div>

      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-xs text-muted-foreground">Trigger</dt>
          <dd>{workflow.trigger}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">External effects</dt>
          <dd>{workflow.sideEffects}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Status</dt>
          <dd>{impl.note}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">n8n</dt>
          <dd>
            {workflow.n8nFile ? (
              <a
                href={`${SOURCE_URL}/blob/main/n8n/workflows/${workflow.n8nFile}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-xs text-primary-strong underline-offset-4 hover:underline"
              >
                {workflow.n8nFile}
                <ExternalLink className="size-3" aria-hidden />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            ) : (
              <span className="text-muted-foreground">
                {impl.kind === "planned" ? `Arrives with ${impl.milestone}` : "App only"}
              </span>
            )}
          </dd>
        </div>
      </dl>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label={`Runs, last ${STATS_WINDOW_DAYS} days`} value={summary.runs} />
        <StatTile
          label="Success rate"
          value={percent(summary.successRate)}
          hint={`${summary.succeeded} of ${summary.runs - summary.running} finished`}
        />
        <StatTile
          label="Average duration"
          value={formatDuration(summary.avgMs)}
          hint={summary.p95Ms !== null ? `95% under ${formatDuration(summary.p95Ms)}` : "Measured"}
        />
        <StatTile
          label="Needs review / failed"
          value={`${summary.needsReview} / ${summary.failed}`}
          hint="Each one is listed below"
        />
      </dl>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Diagram</h2>
          </CardTitle>
          <CardDescription>
            {selected ? (
              <>
                Step status from the run <RelativeTime iso={selected.startedAt} /> (
                {runStatus(selected.status).label.toLowerCase()}). Pick another run below.
              </>
            ) : (
              "No runs yet. Each step shows its status once the workflow has run."
            )}
          </CardDescription>
          {selected?.isSimulated ? (
            <CardAction>
              <Badge variant="simulated">Simulated run</Badge>
            </CardAction>
          ) : null}
        </CardHeader>
        <CardContent className="grid gap-3">
          <CategoryLegend only={categories} />
          <WorkflowDiagram
            nodes={workflow.nodes}
            states={nodeStates(workflow, selected)}
            stats={detail.steps}
            links={LINKS}
            label={`${workflow.name} diagram, ${workflow.nodes.length} steps`}
          />
        </CardContent>
      </Card>

      {workflow.key === "error_recovery" ? (
        <Suspense fallback={<Skeleton className="h-48 w-full" />}>
          <RecoveryQueue />
        </Suspense>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <RunHistory detail={detail} />
        {selected ? <RunDetail run={selected} workflowKey={workflow.key} /> : null}
      </div>
    </div>
  );
}

async function RecoveryQueue() {
  const ctx = await requireMember("data.view");
  const items = await listRecoveryQueue(ctx);
  const canAct = ctx.can("leads.write");
  return (
    <Card data-testid="recovery-queue">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <LifeBuoy className="size-4" aria-hidden />
          <h2>Recovery queue</h2>
        </CardTitle>
        <CardDescription>
          Jobs that failed or wait for a person. Retry is offered only for steps that are safe to
          repeat; an email send or a booking whose outcome is unclear is checked where it happened.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <CircleCheck className="size-4 text-success" aria-hidden />
            Nothing needs attention.
          </p>
        ) : (
          <ul className="grid divide-y divide-border" aria-label="Jobs needing attention">
            {items.map((item) => (
              <RecoveryRow key={item.id} item={item} canAct={canAct} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function RecoveryRow({ item, canAct }: { item: RecoveryItem; canAct: boolean }) {
  const label = JOB_TYPE_LABEL[item.type] ?? item.type;
  const state = JOB_STATE[item.status] ?? JOB_STATE.failed!;
  return (
    <li
      className="grid gap-2 py-3 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start"
      data-job-type={item.type}
      data-job-status={item.status}
    >
      <div className="grid min-w-0 gap-1">
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">{label}</span>
          <Badge variant={state.variant} title={state.hint}>
            {state.label}
          </Badge>
          {item.leadId ? (
            <Link
              href={`/app/leads/${item.leadId}`}
              className="text-muted-foreground underline-offset-4 hover:underline"
            >
              {item.leadName ?? "Lead"}
            </Link>
          ) : null}
        </p>
        {item.error ? <p className="text-xs break-words text-danger-strong">{item.error}</p> : null}
        <p className="text-xs text-muted-foreground">
          {item.attempts} {item.attempts === 1 ? "attempt" : "attempts"}
          {item.autoRetried ? " · retried once automatically" : null}
          {item.manualRetries ? ` · retried by hand ${item.manualRetries}×` : null}
          {item.finishedAt ? (
            <>
              {" · "}
              <RelativeTime iso={item.finishedAt} />
            </>
          ) : null}
          {item.runHref ? (
            <>
              {" · "}
              <Link href={item.runHref} className="underline-offset-4 hover:underline">
                View run
              </Link>
            </>
          ) : null}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        {item.resolveHref ? (
          <Button asChild size="sm" variant="outline">
            <Link href={item.resolveHref}>Resolve</Link>
          </Button>
        ) : null}
        {canAct ? (
          <RecoveryActions jobId={item.id} label={label} canRetry={item.canRetry} canDismiss />
        ) : null}
      </div>
    </li>
  );
}

function RunHistory({ detail }: { detail: WorkflowDetail }) {
  const { runs, selected, workflow } = detail;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <History className="size-4" aria-hidden />
          <h2>Run history</h2>
        </CardTitle>
        <CardDescription>
          {runs.length === 1 ? "The latest run." : `The latest ${runs.length} runs.`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {runs.length ? (
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-1" aria-label="Runs">
            {runs.map((run) => {
              const status = runStatus(run.status);
              const current = run.id === selected?.id;
              return (
                <li key={run.id}>
                  <Link
                    href={`/app/workflows/${workflow.key}?run=${run.id}`}
                    scroll={false}
                    aria-current={current ? "true" : undefined}
                    className={cn(
                      "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 rounded-md px-2 py-2 text-sm transition-colors hover:bg-muted",
                      current && "bg-muted ring-1 ring-border-strong",
                    )}
                  >
                    <Badge variant={status.variant} dot>
                      {status.label}
                    </Badge>
                    <span className="truncate">
                      {run.lead?.name ?? TRIGGER_LABEL[run.trigger] ?? run.trigger}
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {formatDuration(run.durationMs)}
                    </span>
                    <span className="col-start-2 col-end-4 text-xs text-muted-foreground">
                      <RelativeTime iso={run.startedAt} />
                      {run.error ? ` · ${run.error}` : ""}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty className="py-10">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <History aria-hidden />
              </EmptyMedia>
              <EmptyTitle>No runs yet</EmptyTitle>
              <EmptyDescription>{workflow.implementation.note}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </CardContent>
    </Card>
  );
}

const STEP_ICON = {
  succeeded: { Icon: CircleCheck, className: "text-success" },
  failed: { Icon: CircleX, className: "text-danger" },
  skipped: { Icon: MinusCircle, className: "text-muted-foreground" },
  running: { Icon: Loader2, className: "animate-spin text-info" },
} as const;

function RunDetail({ run, workflowKey }: { run: WorkflowRun; workflowKey: string }) {
  const status = runStatus(run.status);
  const recorded = workflowOf(workflowKey)?.nodes.filter((n) => n.recorded) ?? [];
  const missing = recorded.filter((n) => !run.events.some((e) => e.stepKey === n.id));
  return (
    <Card data-run-id={run.id} className="self-start lg:sticky lg:top-20">
      <CardHeader>
        <CardTitle>
          <h2>Run detail</h2>
        </CardTitle>
        <CardDescription>
          <RelativeTime iso={run.startedAt} /> · {TRIGGER_LABEL[run.trigger] ?? run.trigger} ·{" "}
          {run.driver === "n8n" ? "n8n" : "App worker"}
        </CardDescription>
        <CardAction className="flex flex-wrap justify-end gap-1.5">
          <Badge variant={status.variant} dot>
            {status.label}
          </Badge>
          {run.isSimulated ? <Badge variant="simulated">Simulated</Badge> : null}
        </CardAction>
      </CardHeader>
      <CardContent className="grid gap-4">
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs text-muted-foreground">Duration</dt>
            <dd className="tabular-nums">{formatDuration(run.durationMs)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Lead</dt>
            <dd className="truncate">
              {run.lead ? (
                <Link
                  href={`/app/leads/${run.lead.id}`}
                  className="underline-offset-4 hover:underline"
                >
                  {run.lead.name}
                </Link>
              ) : (
                "—"
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Steps</dt>
            <dd className="tabular-nums">
              {run.events.length} of {recorded.length}
            </dd>
          </div>
        </dl>
        {run.error ? (
          <p
            className={cn(
              "rounded-md border px-3 py-2 text-sm",
              run.status === "needs_review"
                ? "border-warning/30 bg-warning-subtle text-warning-strong"
                : "border-danger/25 bg-danger-subtle text-danger-strong",
            )}
          >
            {run.error}
          </p>
        ) : null}
        <ol className="grid gap-3" aria-label="Steps in this run">
          {run.events.map((e) => {
            const icon = STEP_ICON[e.status as keyof typeof STEP_ICON] ?? STEP_ICON.skipped;
            return (
              <li key={e.sequence} className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-2.5">
                <icon.Icon className={cn("mt-0.5 size-4", icon.className)} aria-label={e.status} />
                <span className="text-sm font-medium">{stepLabel(workflowKey, e.stepKey)}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {formatDuration(e.durationMs)}
                </span>
                {e.error ? (
                  <p className="col-start-2 col-end-4 text-xs break-words text-danger-strong">
                    {e.error}
                  </p>
                ) : null}
                {e.facts.length ? (
                  <dl className="col-start-2 col-end-4 mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                    {e.facts.map((f) => (
                      <div key={f.label} className="flex gap-1">
                        <dt>{f.label}:</dt>
                        <dd className="break-all text-foreground">{f.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
              </li>
            );
          })}
          {missing.map((n) => (
            <li
              key={n.id}
              className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 text-muted-foreground"
            >
              <CircleDashed className="mt-0.5 size-4" aria-label="Not reached" />
              <span className="text-sm">{n.label} — not reached</span>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

function WorkflowSkeleton() {
  return (
    <div className="grid gap-6" role="status" aria-busy aria-label="Loading workflow">
      <Skeleton className="h-4 w-28" />
      <div className="grid gap-2">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <Skeleton className="h-80 w-full" />
      <div className="grid gap-6 lg:grid-cols-[2fr_3fr]">
        <Skeleton className="h-96" />
        <Skeleton className="h-96" />
      </div>
    </div>
  );
}
