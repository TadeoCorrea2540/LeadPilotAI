import {
  CalendarCheck,
  CheckCircle2,
  Clock,
  FileSearch,
  Globe,
  Inbox,
  MailCheck,
  RefreshCw,
  UserCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { QualificationBadge } from "@/features/leads/qualification-badge";
import type { WorkflowStepKey } from "@/lib/marketing/content";
import { SAMPLE_ASSESSMENT, SAMPLE_EMAIL, SAMPLE_LEADS } from "@/lib/marketing/sample";
import { SCORE_CATEGORIES, computeTotal, labelFor } from "@/lib/scoring";

const lead = SAMPLE_LEADS[0]!;

function Card({ children }: { children: React.ReactNode }) {
  return <div className="rounded-lg border border-border bg-background p-4">{children}</div>;
}

function Row({
  icon: Icon,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <li className="flex items-center gap-2.5 text-sm">
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1">{children}</span>
    </li>
  );
}

function Capture() {
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2">
        <Inbox className="size-4 text-muted-foreground" aria-hidden />
        <p className="text-sm font-medium">New lead</p>
        <Badge variant="neutral">Web form</Badge>
      </div>
      <dl className="mt-3 grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
        <dt className="text-muted-foreground">Name</dt>
        <dd>{lead.name}</dd>
        <dt className="text-muted-foreground">Email</dt>
        <dd className="truncate">{SAMPLE_EMAIL.to}</dd>
        <dt className="text-muted-foreground">Company</dt>
        <dd>{lead.company}</dd>
        <dt className="text-muted-foreground">Duplicates</dt>
        <dd className="flex items-center gap-1.5">
          <CheckCircle2 className="size-3.5 text-success" aria-hidden />
          None found
        </dd>
      </dl>
    </Card>
  );
}

function Research() {
  return (
    <Card>
      <ul className="grid gap-2.5">
        <Row icon={Globe}>
          lumen-analytics.example/about{" "}
          <span className="text-muted-foreground">· fetched 09:14</span>
        </Row>
        <Row icon={Globe}>
          lumen-analytics.example/careers{" "}
          <span className="text-muted-foreground">· fetched 09:14</span>
        </Row>
        <Row icon={FileSearch}>Summary: B2B analytics, sales team hiring, inbound-led growth</Row>
      </ul>
      <p className="mt-3 text-xs text-muted-foreground">
        Page text is wrapped as untrusted data before the AI reads it.
      </p>
    </Card>
  );
}

function Qualify() {
  const total = computeTotal(SAMPLE_ASSESSMENT.categories);
  return (
    <Card>
      <div className="flex items-baseline gap-2">
        <span className="text-3xl font-semibold tracking-tight tabular-nums">{total}</span>
        <span className="text-sm text-muted-foreground">/ 100</span>
        <span className="ml-auto">
          <QualificationBadge value={labelFor(total)} />
        </span>
      </div>
      <ul className="mt-3 grid gap-2">
        {SCORE_CATEGORIES.map(({ key, label, max }) => {
          const score = SAMPLE_ASSESSMENT.categories[key].score;
          return (
            <li
              key={key}
              className="grid grid-cols-[8.5rem_minmax(0,1fr)_2.5rem] items-center gap-3"
            >
              <span className="truncate text-xs text-muted-foreground">{label}</span>
              <span className="h-1.5 overflow-hidden rounded-full bg-muted">
                <span
                  className="block h-full rounded-full bg-primary"
                  style={{ width: `${(score / max) * 100}%` }}
                />
              </span>
              <span className="text-right text-xs font-medium tabular-nums">
                {score}/{max}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function Draft() {
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-sm font-medium">{SAMPLE_EMAIL.subject}</p>
        <Badge variant="ai">{SAMPLE_EMAIL.tone}</Badge>
      </div>
      <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">{SAMPLE_EMAIL.body[1]}</p>
      <ul className="mt-3 grid gap-1.5 border-t border-border pt-3">
        {SAMPLE_EMAIL.checks.map((c) => (
          <li key={c} className="flex items-center gap-2 text-xs">
            <CheckCircle2 className="size-3.5 shrink-0 text-success" aria-hidden />
            {c}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Approve() {
  return (
    <Card>
      <ol className="grid gap-3">
        <Row icon={UserCheck}>
          Approved by a workspace member <span className="text-muted-foreground">· version 2</span>
        </Row>
        <Row icon={MailCheck}>
          <span className="inline-flex flex-wrap items-center gap-2">
            Delivered
            <Badge variant="simulated">Sent (simulated)</Badge>
          </span>
        </Row>
      </ol>
      <p className="mt-3 text-xs text-muted-foreground">
        In the demo, nothing leaves the app: sends are simulated and labeled.
      </p>
    </Card>
  );
}

function Book() {
  return (
    <Card>
      <ul className="grid gap-3">
        <Row icon={CalendarCheck}>
          Intro call · Thu 10:00–10:30{" "}
          <span className="text-muted-foreground">(lead&apos;s time zone)</span>
        </Row>
        <Row icon={RefreshCw}>
          <span className="inline-flex flex-wrap items-center gap-2">
            CRM contact updated
            <Badge variant="simulated">Simulated sync</Badge>
          </span>
        </Row>
      </ul>
    </Card>
  );
}

function Track() {
  const events = [
    { label: "Stage: New → Qualified", meta: "By you" },
    { label: "Research & qualification", meta: "5 steps · succeeded" },
    { label: "AI usage recorded", meta: "Model, prompt version, est. cost" },
  ];
  return (
    <Card>
      <ol className="grid gap-3">
        {events.map((e) => (
          <li key={e.label} className="flex items-start gap-2.5 text-sm">
            <Clock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span>
              {e.label}
              <span className="block text-xs text-muted-foreground">{e.meta}</span>
            </span>
          </li>
        ))}
      </ol>
    </Card>
  );
}

export const EXPLAINER_VISUALS: Record<WorkflowStepKey, () => React.ReactNode> = {
  capture: Capture,
  research: Research,
  qualify: Qualify,
  draft: Draft,
  approve: Approve,
  book: Book,
  track: Track,
};
