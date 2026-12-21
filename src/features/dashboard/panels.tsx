import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  CircleAlert,
  History,
  Inbox,
  MailCheck,
  Plug,
  Sparkles,
  UserCheck,
  type LucideIcon,
} from "lucide-react";
import { RelativeTime } from "@/components/relative-time";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { integrationStatus, PROVIDER_LABELS, PROVIDER_ORDER } from "@/features/integrations/labels";
import {
  labelOf,
  SOURCE_LABELS,
  STAGE_LABELS,
  type QualificationKey,
} from "@/features/leads/labels";
import { QualificationBadge } from "@/features/leads/qualification-badge";
import { runStatus } from "@/features/workflows/status";
import { workflowName } from "@/lib/workflows/catalog";
import { formatDuration } from "@/lib/workflows/stats";
import type { DashboardActivity, IntegrationHealth, PendingAction } from "@/lib/analytics/activity";

function Panel({
  title,
  description,
  href,
  hrefLabel,
  children,
  id,
}: {
  title: string;
  description?: React.ReactNode;
  href?: string;
  hrefLabel?: string;
  children: React.ReactNode;
  id: string;
}) {
  return (
    <Card data-panel={id}>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
        {href ? (
          <CardAction>
            <Link
              href={href}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary-strong underline-offset-4 hover:underline"
            >
              {hrefLabel ?? "View all"}
              <ArrowRight className="size-3" aria-hidden />
            </Link>
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function Empty({ icon: Icon, children }: { icon: LucideIcon; children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-2 rounded-md border border-dashed border-border px-3 py-6 text-sm text-muted-foreground">
      <Icon className="size-4 shrink-0" aria-hidden />
      {children}
    </p>
  );
}

const ACTION_META: Record<
  PendingAction["kind"],
  { icon: LucideIcon; label: string; className: string }
> = {
  confirm_delivery: { icon: CircleAlert, label: "Confirm delivery", className: "text-warning" },
  approve_draft: { icon: MailCheck, label: "Approve email", className: "text-primary" },
  review_lead: { icon: UserCheck, label: "Review lead", className: "text-warning" },
  review_run: { icon: History, label: "Review run", className: "text-warning" },
};

export function PendingActionsPanel({ pending }: { pending: DashboardActivity["pending"] }) {
  const more = pending.total - pending.items.length;
  return (
    <Panel
      id="pending"
      title="Needs a person"
      description={
        pending.total
          ? `${pending.total} item${pending.total === 1 ? "" : "s"} waiting for approval or review.`
          : "Nothing is waiting for approval or review."
      }
      href="/app/email"
      hrefLabel="Email Center"
    >
      {pending.items.length ? (
        <ul className="-mx-2 grid grid-cols-1 gap-1">
          {pending.items.map((item) => {
            const meta = ACTION_META[item.kind];
            return (
              <li key={`${item.kind}-${item.id}`}>
                <Link
                  href={item.href}
                  className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2.5 rounded-md px-2 py-2 hover:bg-muted"
                  data-action={item.kind}
                >
                  <meta.icon className={`mt-0.5 size-4 ${meta.className}`} aria-hidden />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium" title={item.title}>
                      {item.title}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {meta.label} · {item.detail}
                    </span>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    <RelativeTime iso={item.at} />
                  </span>
                </Link>
              </li>
            );
          })}
          {more > 0 ? (
            <li className="px-2 pt-1 text-xs text-muted-foreground">And {more} more.</li>
          ) : null}
        </ul>
      ) : (
        <Empty icon={UserCheck}>You&apos;re all caught up.</Empty>
      )}
    </Panel>
  );
}

export function RecommendationsPanel({ items }: { items: DashboardActivity["recommendations"] }) {
  const simulated = items.some((i) => i.isSimulated);
  return (
    <Panel
      id="recommendations"
      title="AI recommendations"
      description="Next steps from the latest qualification of your best open leads."
      href="/app/leads"
      hrefLabel="Leads"
    >
      {items.length ? (
        <ul className="grid gap-3">
          {items.map((r) => (
            <li key={r.leadId} className="grid gap-1" data-recommendation={r.leadId}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Link
                  href={`/app/leads/${r.leadId}`}
                  className="text-sm font-medium underline-offset-4 hover:underline"
                >
                  {r.name}
                </Link>
                <QualificationBadge value={r.qualification as QualificationKey} />
                <span className="text-xs text-muted-foreground tabular-nums">
                  {r.score ?? "—"} · {labelOf(STAGE_LABELS, r.stage)}
                </span>
              </div>
              <p className="flex gap-1.5 text-sm text-muted-foreground">
                <Sparkles className="mt-0.5 size-3.5 shrink-0 text-ai" aria-hidden />
                <span>{r.action}</span>
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <Empty icon={Sparkles}>No open Hot or Warm leads with a recommendation yet.</Empty>
      )}
      {simulated ? (
        <p className="mt-3 text-xs text-muted-foreground">
          <Badge variant="simulated" className="mr-1.5">
            Simulated AI
          </Badge>
          Written by the fixture provider, not a live model.
        </p>
      ) : null}
    </Panel>
  );
}

export function MeetingsPanel({
  meetings,
  timeZone,
}: {
  meetings: DashboardActivity["meetings"];
  timeZone: string;
}) {
  const when = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  return (
    <Panel id="meetings" title="Upcoming meetings" href="/app/calendar" hrefLabel="Calendar">
      {meetings.length ? (
        <ul className="grid gap-3">
          {meetings.map((m) => (
            <li
              key={m.id}
              className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5"
              data-meeting={m.id}
            >
              <CalendarClock className="mt-0.5 size-4 text-muted-foreground" aria-hidden />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{m.title}</p>
                <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
                  <time dateTime={m.startsAt} className="tabular-nums">
                    {when.format(new Date(m.startsAt))}
                  </time>
                  {m.lead ? (
                    <>
                      ·
                      <Link
                        href={`/app/leads/${m.lead.id}`}
                        className="underline-offset-4 hover:underline"
                      >
                        {m.lead.name}
                      </Link>
                    </>
                  ) : null}
                  {m.provider === "simulated" ? <Badge variant="simulated">Simulated</Badge> : null}
                </p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Empty icon={CalendarClock}>No meetings booked from now on.</Empty>
      )}
    </Panel>
  );
}

export function RecentLeadsPanel({ leads }: { leads: DashboardActivity["recentLeads"] }) {
  return (
    <Panel id="recent-leads" title="Recent leads" href="/app/leads" hrefLabel="All leads">
      {leads.length ? (
        <ul className="-mx-2 grid grid-cols-1 gap-1">
          {leads.map((l) => (
            <li key={l.id}>
              <Link
                href={`/app/leads/${l.id}`}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 rounded-md px-2 py-2 hover:bg-muted"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{l.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {l.company ?? "No company"} · {labelOf(SOURCE_LABELS, l.source)} ·{" "}
                    <RelativeTime iso={l.receivedAt} />
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {l.score ?? "—"}
                  </span>
                  <QualificationBadge value={l.qualification as QualificationKey} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Empty icon={Inbox}>No leads yet. Add one or import a CSV from Leads.</Empty>
      )}
    </Panel>
  );
}

export function WorkflowActivityPanel({ runs }: { runs: DashboardActivity["runs"] }) {
  return (
    <Panel
      id="workflow-activity"
      title="Workflow activity"
      href="/app/workflows"
      hrefLabel="Workflows"
    >
      {runs.length ? (
        <ul className="-mx-2 grid grid-cols-1 gap-1">
          {runs.map((r) => {
            const status = runStatus(r.status);
            return (
              <li key={r.id}>
                <Link
                  href={`/app/workflows/${r.workflowKey}?run=${r.id}`}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-md px-2 py-2 hover:bg-muted"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">
                      {workflowName(r.workflowKey)}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {r.lead ? `${r.lead} · ` : ""}
                      <RelativeTime iso={r.startedAt} /> · {formatDuration(r.durationMs)}
                      {r.isSimulated ? " · simulated" : ""}
                    </span>
                  </span>
                  <Badge variant={status.variant} dot>
                    {status.label}
                  </Badge>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty icon={History}>No automation runs yet.</Empty>
      )}
    </Panel>
  );
}

export function IntegrationHealthPanel({ integrations }: { integrations: IntegrationHealth[] }) {
  const byProvider = new Map(integrations.map((i) => [i.provider, i]));
  const extra = integrations.filter(
    (i) => !(PROVIDER_ORDER as readonly string[]).includes(i.provider),
  );
  const rows = [...PROVIDER_ORDER.map((p) => byProvider.get(p) ?? null), ...extra].map(
    (row, i) =>
      row ?? {
        provider: PROVIDER_ORDER[i]!,
        mode: "live",
        status: "config_required",
        lastSyncAt: null,
        lastError: null,
      },
  );
  const simulated = rows.some((r) => r.status === "demo");
  return (
    <Panel
      id="integrations"
      title="Integration health"
      description={simulated ? "Demo workspaces use simulated connections only." : undefined}
      href="/app/integrations"
      hrefLabel="Integrations"
    >
      <ul className="grid gap-2.5">
        {rows.map((r) => {
          const status = integrationStatus(r.status);
          return (
            <li
              key={r.provider}
              className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2.5"
              data-integration={r.provider}
            >
              <Plug className="size-4 text-muted-foreground" aria-hidden />
              <span className="min-w-0">
                <span className="block truncate text-sm">
                  {PROVIDER_LABELS[r.provider] ?? r.provider}
                </span>
                {r.lastError ? (
                  <span className="block truncate text-xs text-danger-strong" title={r.lastError}>
                    {r.lastError}
                  </span>
                ) : r.lastSyncAt ? (
                  <span className="block text-xs text-muted-foreground">
                    Last sync <RelativeTime iso={r.lastSyncAt} />
                  </span>
                ) : null}
              </span>
              <Badge
                variant={status.variant}
                dot={status.variant !== "simulated" && status.variant !== "outline"}
              >
                {status.label}
              </Badge>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
