import Link from "next/link";
import {
  ArrowRight,
  CircleCheck,
  CircleSlash,
  History,
  Inbox,
  ListChecks,
  Search,
  Wrench,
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
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { runStatus } from "@/features/workflows/status";
import { formatDuration } from "@/lib/workflows/stats";
import { EFFECT_LABELS, TASK_LABELS, TOOL_LABELS, TOOL_STATUS } from "./labels";

const count = (n: number) => n.toLocaleString("en-US");
const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

export function Panel({
  id,
  title,
  description,
  href,
  hrefLabel,
  children,
}: {
  id: string;
  title: string;
  description?: React.ReactNode;
  href?: string;
  hrefLabel?: string;
  children: React.ReactNode;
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

const rowLink =
  "font-medium underline-offset-4 hover:underline focus-visible:underline truncate min-w-0";

// ─── Review queue ───────────────────────────────────────────────────────────

export type ReviewView = {
  leads: { id: string; name: string; company: string | null }[];
  leadsCount: number;
  drafts: { id: string; subject: string; lead: string | null }[];
  draftsCount: number;
  runsCount: number;
};

export function ReviewPanel({ review }: { review: ReviewView }) {
  const total = review.leadsCount + review.draftsCount + review.runsCount;
  return (
    <Panel
      id="agent-review"
      title="Needs your review"
      description="AI output that waits for a person before anything happens"
    >
      {total === 0 ? (
        <Empty icon={CircleCheck}>Nothing is waiting for review.</Empty>
      ) : (
        <div className="grid gap-4 text-sm">
          {review.draftsCount ? (
            <section className="grid gap-1.5">
              <h3 className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                Email drafts to approve
                <Link href="/app/email" className="text-primary-strong hover:underline">
                  {count(review.draftsCount)}
                </Link>
              </h3>
              <ul className="grid gap-1">
                {review.drafts.map((d) => (
                  <li key={d.id} className="flex min-w-0 items-baseline gap-2">
                    <Link href={`/app/email?draft=${d.id}`} className={rowLink}>
                      {d.subject}
                    </Link>
                    {d.lead ? (
                      <span className="shrink-0 text-xs text-muted-foreground">{d.lead}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {review.leadsCount ? (
            <section className="grid gap-1.5">
              <h3 className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                Scores to review
                <Link href="/app/leads" className="text-primary-strong hover:underline">
                  {count(review.leadsCount)}
                </Link>
              </h3>
              <ul className="grid gap-1">
                {review.leads.map((l) => (
                  <li key={l.id} className="flex min-w-0 items-baseline gap-2">
                    <Link href={`/app/leads/${l.id}`} className={rowLink}>
                      {l.name}
                    </Link>
                    {l.company ? (
                      <span className="truncate text-xs text-muted-foreground">{l.company}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {review.runsCount ? (
            <p className="flex items-center justify-between text-xs text-muted-foreground">
              Workflow runs that need review
              <Link
                href="/app/workflows"
                className="font-medium text-primary-strong hover:underline"
              >
                {count(review.runsCount)}
              </Link>
            </p>
          ) : null}
        </div>
      )}
    </Panel>
  );
}

// ─── Current tasks ──────────────────────────────────────────────────────────

export type TasksView = {
  queued: number;
  running: number;
  failed24h: number;
  items: {
    id: string;
    label: string;
    status: string;
    attempts: number;
    lead: { id: string; name: string } | null;
    createdAt: string;
  }[];
};

export function TasksPanel({ tasks }: { tasks: TasksView }) {
  return (
    <Panel
      id="agent-tasks"
      title="Current tasks"
      description={
        tasks.failed24h
          ? `${count(tasks.failed24h)} failed or need review in the last 24 hours`
          : "Background jobs queued or running now"
      }
    >
      {tasks.items.length === 0 ? (
        <Empty icon={ListChecks}>No background tasks are running.</Empty>
      ) : (
        <ul className="grid gap-2 text-sm">
          {tasks.items.map((t) => (
            <li key={t.id} className="flex min-w-0 items-center gap-2">
              <Badge variant={t.status === "running" ? "info" : "neutral"} dot>
                {t.status === "running" ? "Running" : "Queued"}
              </Badge>
              <span className="truncate">
                {t.label}
                {t.lead ? (
                  <>
                    {" · "}
                    <Link href={`/app/leads/${t.lead.id}`} className="font-medium hover:underline">
                      {t.lead.name}
                    </Link>
                  </>
                ) : null}
              </span>
              <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                <RelativeTime iso={t.createdAt} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

// ─── Capabilities ───────────────────────────────────────────────────────────

export function ToolsPanel({
  tools,
  cannot,
}: {
  tools: { name: string; label: string; effect: string }[];
  cannot: readonly string[];
}) {
  return (
    <Panel
      id="agent-tools"
      title="What the agent can do"
      description="Every tool runs with your role, in this workspace only, and is logged"
    >
      <ul className="grid gap-1.5 text-sm">
        {tools.map((t) => (
          <li key={t.name} className="flex items-start gap-2">
            <Wrench className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1">{t.label}</span>
            <Badge variant={t.effect === "read" ? "neutral" : "ai"}>
              {EFFECT_LABELS[t.effect]}
            </Badge>
          </li>
        ))}
      </ul>
      <h3 className="mt-4 mb-1.5 text-xs font-medium text-muted-foreground">It has no tool to</h3>
      <ul className="grid gap-1 text-sm text-muted-foreground">
        {cannot.map((c) => (
          <li key={c} className="flex items-start gap-2">
            <CircleSlash className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {c}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

// ─── Recent qualification runs ──────────────────────────────────────────────

export type RunView = {
  id: string;
  status: string;
  isSimulated: boolean;
  durationMs: number | null;
  startedAt: string;
  lead: { id: string; name: string } | null;
};

export function RunsPanel({ runs }: { runs: RunView[] }) {
  return (
    <Panel
      id="agent-runs"
      title="Recent qualification runs"
      description="Research and scoring, newest first"
      href="/app/workflows/research_qualification"
      hrefLabel="Workflow"
    >
      {runs.length === 0 ? (
        <Empty icon={History}>No qualification has run yet.</Empty>
      ) : (
        <ul className="grid gap-2 text-sm">
          {runs.map((r) => {
            const s = runStatus(r.status);
            return (
              <li key={r.id} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <Badge variant={s.variant} dot>
                  {s.label}
                </Badge>
                {r.lead ? (
                  <Link href={`/app/leads/${r.lead.id}`} className={rowLink}>
                    {r.lead.name}
                  </Link>
                ) : (
                  <span className="text-muted-foreground">Lead removed</span>
                )}
                {r.isSimulated ? <Badge variant="simulated">Simulated</Badge> : null}
                <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                  {r.durationMs !== null ? `${formatDuration(r.durationMs)} · ` : ""}
                  <RelativeTime iso={r.startedAt} />
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

// ─── AI usage ───────────────────────────────────────────────────────────────

export type UsageView = {
  windowDays: number;
  byTask: {
    task: string;
    calls: number;
    failures: number;
    inputTokens: number;
    outputTokens: number;
    costUsd: number;
    simulatedCalls: number;
  }[];
  totalCalls: number;
  totalCostUsd: number;
  allSimulated: boolean;
  truncated: boolean;
};

export function UsagePanel({ usage }: { usage: UsageView }) {
  return (
    <Panel
      id="agent-usage"
      title="AI usage"
      description={`Last ${usage.windowDays} days. Costs are estimates from published prices; simulated calls cost $0 and their token counts are estimates.`}
    >
      {usage.totalCalls === 0 ? (
        <Empty icon={Inbox}>No AI calls in the last {usage.windowDays} days.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <Table className="text-sm">
            <TableHeader>
              <TableRow>
                <TableHead>Task</TableHead>
                <TableHead className="text-right">Calls</TableHead>
                <TableHead className="text-right">Tokens in / out</TableHead>
                <TableHead className="text-right">Est. cost</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {usage.byTask.map((r) => (
                <TableRow key={r.task}>
                  <TableCell>
                    <span className="flex flex-wrap items-center gap-1.5">
                      {TASK_LABELS[r.task] ?? r.task}
                      {r.simulatedCalls === r.calls ? (
                        <Badge variant="simulated">Simulated</Badge>
                      ) : r.simulatedCalls ? (
                        <Badge variant="simulated">{count(r.simulatedCalls)} simulated</Badge>
                      ) : null}
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {count(r.calls)}
                    {r.failures ? (
                      <span className="block text-xs text-danger-strong">
                        {count(r.failures)} failed
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {count(r.inputTokens)} / {count(r.outputTokens)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.simulatedCalls === r.calls ? "$0.00" : `${usd.format(r.costUsd)} est.`}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell>Total</TableCell>
                <TableCell className="text-right tabular-nums">{count(usage.totalCalls)}</TableCell>
                <TableCell />
                <TableCell className="text-right tabular-nums" data-testid="agent-usage-total">
                  {usage.allSimulated ? "$0.00" : `${usd.format(usage.totalCostUsd)} est.`}
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
          {usage.truncated ? (
            <p className="mt-2 text-xs text-muted-foreground">
              Showing the first 10,000 calls; totals may be incomplete.
            </p>
          ) : null}
        </div>
      )}
    </Panel>
  );
}

// ─── Research findings ──────────────────────────────────────────────────────

export type ResearchView = {
  id: string;
  company: string;
  summary: string;
  signals: number;
  isSimulated: boolean;
  createdAt: string;
};

export function ResearchPanel({ research }: { research: ResearchView[] }) {
  return (
    <Panel
      id="agent-research"
      title="Latest research findings"
      description="Summaries of public company pages, each claim cited on the lead's page"
    >
      {research.length === 0 ? (
        <Empty icon={Search}>No company research has completed yet.</Empty>
      ) : (
        <ul className="grid gap-3 text-sm">
          {research.map((r) => (
            <li key={r.id} className="grid gap-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium">{r.company}</span>
                {r.isSimulated ? <Badge variant="simulated">Simulated</Badge> : null}
                <span className="ml-auto text-xs text-muted-foreground">
                  <RelativeTime iso={r.createdAt} />
                </span>
              </div>
              <p className="line-clamp-3 text-muted-foreground">{r.summary}</p>
              {r.signals ? (
                <p className="text-xs text-muted-foreground tabular-nums">
                  {r.signals === 1 ? "1 buying signal" : `${count(r.signals)} buying signals`}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

// ─── Tool-call log ──────────────────────────────────────────────────────────

export type ToolCallView = {
  id: string;
  tool: string;
  status: string;
  summary: string | null;
  durationMs: number | null;
  isSimulated: boolean;
  mine: boolean;
  createdAt: string;
};

export function ToolLogPanel({ calls, isAdmin }: { calls: ToolCallView[]; isAdmin: boolean }) {
  return (
    <Panel
      id="agent-tool-log"
      title="Agent tool calls"
      description={
        isAdmin
          ? "Every tool the agent used in this workspace, by anyone"
          : "Every tool the agent used for you"
      }
    >
      {calls.length === 0 ? (
        <Empty icon={Wrench}>The agent hasn&apos;t used any tools yet.</Empty>
      ) : (
        <ul className="grid gap-2 text-sm" data-testid="agent-tool-log">
          {calls.map((c) => {
            const s = TOOL_STATUS[c.status] ?? { label: c.status, variant: "outline" as const };
            return (
              <li key={c.id} className="grid gap-0.5" data-tool-log={c.tool}>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium">{TOOL_LABELS[c.tool] ?? "Unknown tool"}</span>
                  <Badge variant={s.variant} dot>
                    {s.label}
                  </Badge>
                  {c.isSimulated ? <Badge variant="simulated">Simulated</Badge> : null}
                  {isAdmin && !c.mine ? <Badge variant="neutral">Teammate</Badge> : null}
                  <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                    {c.durationMs !== null ? `${count(c.durationMs)} ms · ` : ""}
                    <RelativeTime iso={c.createdAt} />
                  </span>
                </div>
                {c.summary ? (
                  <p className="truncate text-xs text-muted-foreground">{c.summary}</p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
