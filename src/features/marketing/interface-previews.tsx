import { CheckCircle2, Clock, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { QualificationBadge } from "@/features/leads/qualification-badge";
import { STAGE_LABELS } from "@/features/leads/labels";
import { ConfidenceBadge, ScoreBreakdown } from "@/features/leads/score-breakdown";
import { CATEGORY_META } from "@/features/workflows/categories";
import {
  SAMPLE_ASSESSMENT,
  SAMPLE_BOARD,
  SAMPLE_EMAIL,
  SAMPLE_LEADS,
  SAMPLE_RUN,
} from "@/lib/marketing/sample";
import { PIPELINE_STAGES } from "@/lib/pipeline/stages";
import { computeTotal, labelFor } from "@/lib/scoring";
import { workflowOf } from "@/lib/workflows/catalog";
import { cn } from "@/lib/utils";

const TABS = [
  {
    value: "assessment",
    label: "Lead assessment",
    caption:
      "A lead's assessment: five category scores with the evidence behind each, what the AI didn't know, and the total the app computed.",
  },
  {
    value: "email",
    label: "Email approval",
    caption:
      "A draft waiting for approval, with the checks it passed. Nothing is sent until a person approves it.",
  },
  {
    value: "pipeline",
    label: "Pipeline",
    caption:
      "The pipeline board. The AI label stays with the lead whatever stage it is in, and every move is audited.",
  },
  {
    value: "runs",
    label: "Workflow runs",
    caption: "One run of the research and qualification workflow, step by step, with timings.",
  },
] as const;

/** A preview pane: inert picture plus a caption that says what it shows. */
function Frame({ caption, children }: { caption: string; children: React.ReactNode }) {
  return (
    <figure className="grid gap-3">
      <div
        inert
        className="overflow-hidden rounded-xl border border-border bg-background p-3 select-none sm:p-5"
      >
        {children}
      </div>
      <figcaption className="text-sm text-muted-foreground">
        {caption} <span className="whitespace-nowrap">Fictional sample data.</span>
      </figcaption>
    </figure>
  );
}

function AssessmentPreview() {
  const lead = SAMPLE_LEADS[0]!;
  const total = computeTotal(SAMPLE_ASSESSMENT.categories);
  return (
    <div className="grid gap-4 md:grid-cols-[15rem_minmax(0,1fr)]">
      <div className="grid content-start gap-3 rounded-lg border border-border bg-card p-4">
        <div>
          <p className="text-sm font-medium">{lead.name}</p>
          <p className="text-xs text-muted-foreground">{lead.company}</p>
        </div>
        <p className="flex items-baseline gap-2">
          <span className="text-4xl font-semibold tracking-tight tabular-nums">{total}</span>
          <span className="text-sm text-muted-foreground">/ 100</span>
        </p>
        <div className="flex flex-wrap gap-1.5">
          <QualificationBadge value={labelFor(total)} />
          <ConfidenceBadge value={SAMPLE_ASSESSMENT.confidence} />
          <Badge variant="simulated">Simulated</Badge>
        </div>
        <div className="border-t border-border pt-3">
          <p className="text-xs font-medium text-muted-foreground">Recommended next step</p>
          <p className="mt-1 text-sm">
            Reply today with a call proposal; confirm budget range on the call.
          </p>
        </div>
      </div>
      <div className="rounded-lg border border-border bg-card p-4">
        <ScoreBreakdown categories={SAMPLE_ASSESSMENT.categories} />
      </div>
    </div>
  );
}

function EmailPreview() {
  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_15rem]">
      <div className="rounded-lg border border-border bg-card">
        <div className="grid gap-1 border-b border-border px-4 py-3 text-sm">
          <p className="flex gap-2">
            <span className="w-14 shrink-0 text-muted-foreground">To</span>
            <span className="truncate">{SAMPLE_EMAIL.to}</span>
          </p>
          <p className="flex gap-2">
            <span className="w-14 shrink-0 text-muted-foreground">Subject</span>
            <span className="font-medium">{SAMPLE_EMAIL.subject}</span>
          </p>
        </div>
        <div className="grid gap-3 px-4 py-4 text-sm leading-relaxed">
          {SAMPLE_EMAIL.body.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      </div>
      <div className="grid content-start gap-3">
        <div className="flex flex-wrap gap-1.5">
          <Badge variant="warning" dot>
            Pending approval
          </Badge>
          <Badge variant="ai">{SAMPLE_EMAIL.tone}</Badge>
        </div>
        <ul className="grid gap-2 rounded-lg border border-border bg-card p-3 text-xs">
          {SAMPLE_EMAIL.checks.map((c) => (
            <li key={c} className="flex gap-2">
              <CheckCircle2 className="size-3.5 shrink-0 text-success" aria-hidden />
              <span>{c}</span>
            </li>
          ))}
        </ul>
        <p className="flex gap-2 rounded-lg bg-muted p-3 text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5 shrink-0" aria-hidden />
          Editing the draft after approval revokes the approval.
        </p>
      </div>
    </div>
  );
}

function PipelinePreview() {
  const shown = new Set(SAMPLE_BOARD.map((c) => c.stage));
  const hidden = PIPELINE_STAGES.filter((s) => !shown.has(s)).length;
  return (
    <div className="grid gap-2">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {SAMPLE_BOARD.map((col) => (
          <div key={col.stage} className="grid content-start gap-2 rounded-lg bg-muted p-2">
            <p className="flex items-center justify-between px-1 text-xs font-medium">
              {STAGE_LABELS[col.stage]}
              <span className="text-muted-foreground tabular-nums">{col.leads.length}</span>
            </p>
            {col.leads.map((l) => (
              <div
                key={l.name}
                className="grid gap-2 rounded-md border border-border bg-card p-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium">{l.name}</p>
                  <p className="truncate text-[11px] text-muted-foreground">{l.company}</p>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <QualificationBadge value={l.label} />
                  <span className="text-xs font-medium tabular-nums">{l.score}</span>
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        + {hidden} more stages: Meeting scheduled, Won, Lost
      </p>
    </div>
  );
}

function RunPreview() {
  const workflow = workflowOf(SAMPLE_RUN.workflow);
  const total = SAMPLE_RUN.steps.reduce((sum, s) => sum + s.ms, 0);
  const longest = Math.max(...SAMPLE_RUN.steps.map((s) => s.ms));
  return (
    <div className="rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        <p className="text-sm font-medium">{workflow?.name}</p>
        <Badge variant="success" dot>
          Succeeded
        </Badge>
        <span className="ml-auto flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
          <Clock className="size-3.5" aria-hidden />
          {(total / 1000).toFixed(1)} s
        </span>
      </div>
      <ol className="divide-y divide-border">
        {SAMPLE_RUN.steps.map((s) => {
          const node = workflow?.nodes.find((n) => n.id === s.node);
          if (!node) return null;
          const meta = CATEGORY_META[node.category];
          return (
            <li key={s.node} className="flex items-center gap-3 px-4 py-2.5">
              <span className={cn("h-6 w-1 shrink-0 rounded-full", meta.stripe)} aria-hidden />
              <meta.Icon className={cn("size-4 shrink-0", meta.icon)} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{node.label}</p>
                <p className="truncate text-xs text-muted-foreground">{meta.label}</p>
              </div>
              <div className="hidden h-1.5 w-32 overflow-hidden rounded-full bg-muted sm:block">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${Math.max(3, (s.ms / longest) * 100)}%` }}
                />
              </div>
              <span className="w-14 text-right text-xs tabular-nums">
                {s.ms >= 1000 ? `${(s.ms / 1000).toFixed(1)} s` : `${s.ms} ms`}
              </span>
              <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden />
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const PANELS = {
  assessment: AssessmentPreview,
  email: EmailPreview,
  pipeline: PipelinePreview,
  runs: RunPreview,
} as const;

export function InterfacePreviews() {
  return (
    <Tabs defaultValue="assessment" className="gap-5">
      <TabsList className="grid h-auto! w-full grid-cols-2 sm:inline-flex sm:w-fit">
        {TABS.map((t) => (
          <TabsTrigger key={t.value} value={t.value} className="h-8 px-3">
            {t.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {TABS.map((t) => {
        const Panel = PANELS[t.value];
        return (
          <TabsContent key={t.value} value={t.value}>
            <Frame caption={t.caption}>
              <Panel />
            </Frame>
          </TabsContent>
        );
      })}
    </Tabs>
  );
}
