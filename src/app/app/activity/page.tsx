import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import {
  Bot,
  ChevronRight,
  History,
  Lock,
  User,
  Webhook,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { RelativeTime } from "@/components/relative-time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { ActivityFilters, ExportActivityButton } from "@/features/activity/activity-controls";
import {
  ACTOR_LABELS,
  actionLabel,
  KIND_LABELS,
  RUN_STATUS,
  TRIGGER_LABELS,
} from "@/features/activity/labels";
import { activityQuery, ACTIVITY_KINDS, parseActivityFilter } from "@/lib/activity/filters";
import { requireMember } from "@/lib/auth/session";
import { cn } from "@/lib/utils";
import { listActivity, type AuditItem, type RunItem } from "@/services/activity/activity";

export const metadata: Metadata = { title: "Activity Logs" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const ACTOR_ICON: Record<string, LucideIcon> = {
  user: User,
  system: Bot,
  webhook: Webhook,
  n8n: Workflow,
};

export default function ActivityPage({ searchParams }: Props) {
  return (
    <Suspense fallback={<ActivitySkeleton />}>
      <ActivityContent searchParams={searchParams} />
    </Suspense>
  );
}

async function ActivityContent({ searchParams }: Props) {
  const filter = parseActivityFilter(await searchParams);
  const ctx = await requireMember("data.view");
  const page = await listActivity(ctx, filter);
  const kinds = page.auditVisible ? ACTIVITY_KINDS : (["runs"] as const);
  const kind = page.auditVisible ? filter.kind : "runs";
  return (
    <div>
      <PageHeader
        title="Activity Logs"
        description="What people, webhooks and automations did in this workspace, newest first."
        actions={
          <>
            {ctx.isDemo ? <Badge variant="simulated">Demo data</Badge> : null}
            {ctx.can("data.export") ? <ExportActivityButton filter={filter} /> : null}
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3 border-b border-border">
        <nav aria-label="Activity type" className="-mb-px flex gap-1">
          {kinds.map((k) => (
            <Link
              key={k}
              href={`/app/activity${activityQuery({ ...filter, kind: k, before: null, actor: k === "runs" ? null : filter.actor })}`}
              aria-current={kind === k ? "page" : undefined}
              className={cn(
                "border-b-2 px-3 py-2 text-sm font-medium transition-colors",
                kind === k
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {KIND_LABELS[k]}
            </Link>
          ))}
        </nav>
        <div className="pb-2">
          <ActivityFilters filter={{ ...filter, kind }} />
        </div>
      </div>

      {!page.auditVisible ? (
        <p className="mb-4 flex items-center gap-2 text-sm text-muted-foreground">
          <Lock className="size-4" aria-hidden />
          The audit trail is visible to admins. You see the workflow runs.
        </p>
      ) : null}

      {page.items.length === 0 ? (
        <Empty className="border border-border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <History aria-hidden />
            </EmptyMedia>
            <EmptyTitle>No activity in this period</EmptyTitle>
            <EmptyDescription>Try a longer period or another filter.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ol
          className="grid divide-y divide-border rounded-lg border border-border bg-card"
          aria-label="Activity"
          data-testid="activity-list"
        >
          {page.items.map((item) =>
            item.kind === "audit" ? (
              <AuditRow key={`a-${item.id}`} item={item} />
            ) : (
              <RunRow key={`r-${item.id}`} item={item} />
            ),
          )}
        </ol>
      )}

      {page.nextBefore ? (
        <div className="mt-4 flex justify-center">
          <Button asChild variant="outline">
            <Link
              href={`/app/activity${activityQuery({ ...filter, kind, before: page.nextBefore })}`}
            >
              Older entries
              <ChevronRight aria-hidden />
            </Link>
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function AuditRow({ item }: { item: AuditItem }) {
  const Icon = ACTOR_ICON[item.actorType] ?? Bot;
  const actor =
    item.actorType === "user"
      ? (item.actorName ?? "A member")
      : (ACTOR_LABELS[item.actorType] ?? item.actorType);
  return (
    <li
      className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
      data-kind="audit"
      data-action={item.action}
    >
      <span className="mt-0.5 grid size-7 place-items-center rounded-full bg-muted">
        <Icon className="size-3.5 text-muted-foreground" aria-hidden />
      </span>
      <div className="grid min-w-0 gap-1">
        <p className="text-sm">
          <span className="font-medium">{actor}</span> {actionLabel(item.action)}
          {item.entityHref ? (
            <>
              {": "}
              <Link
                href={item.entityHref}
                className="font-medium text-primary-strong underline-offset-4 hover:underline"
              >
                {item.entityLabel ?? "Open"}
              </Link>
            </>
          ) : null}
        </p>
        {item.facts.length ? (
          <ul className="flex flex-wrap gap-1.5" aria-label="Details">
            {item.facts.map(([k, v]) => (
              <li key={k} className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                {k}: <span className="text-foreground">{v}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <p className="col-start-2 text-xs text-muted-foreground sm:col-start-3 sm:row-start-1 sm:text-right">
        <RelativeTime iso={item.at} />
      </p>
    </li>
  );
}

function RunRow({ item }: { item: RunItem }) {
  const status = RUN_STATUS[item.status] ?? { label: item.status, variant: "outline" as const };
  return (
    <li
      className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
      data-kind="run"
      data-status={item.status}
    >
      <span className="mt-0.5 grid size-7 place-items-center rounded-full bg-muted">
        <Workflow className="size-3.5 text-muted-foreground" aria-hidden />
      </span>
      <div className="grid min-w-0 gap-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <Link
            href={item.href}
            className="font-medium text-primary-strong underline-offset-4 hover:underline"
          >
            {item.workflowName}
          </Link>
          <Badge variant={status.variant} dot>
            {status.label}
          </Badge>
          {item.simulated ? <Badge variant="simulated">Simulated</Badge> : null}
          {item.driver === "n8n" ? <Badge variant="outline">via n8n</Badge> : null}
        </p>
        <p className="text-xs text-muted-foreground">
          Started by {TRIGGER_LABELS[item.trigger] ?? item.trigger}
          {item.leadId ? (
            <>
              {" · "}
              <Link
                href={`/app/leads/${item.leadId}`}
                className="underline-offset-4 hover:underline"
              >
                {item.leadName ?? "lead"}
              </Link>
            </>
          ) : null}
        </p>
        {item.error ? (
          <p className="text-xs text-danger-strong">
            {item.failedStep ? `Failed at ${item.failedStep.replaceAll("_", " ")}: ` : null}
            {item.error}
          </p>
        ) : null}
      </div>
      <p className="col-start-2 text-xs text-muted-foreground sm:col-start-3 sm:row-start-1 sm:text-right">
        <RelativeTime iso={item.at} />
      </p>
    </li>
  );
}

function ActivitySkeleton() {
  return (
    <div className="grid gap-4" role="status" aria-busy aria-label="Loading activity">
      <Skeleton className="h-10 w-64" />
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-96 w-full" />
    </div>
  );
}
