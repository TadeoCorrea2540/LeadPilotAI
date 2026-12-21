import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowRight,
  CalendarDays,
  ExternalLink,
  Loader2,
  Mail,
  Pencil,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import { EmailText } from "@/components/email-text";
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
import { Skeleton } from "@/components/ui/skeleton";
import { ArchiveLeadButton } from "@/features/leads/archive-button";
import { ExecutionList } from "@/features/leads/execution-list";
import { FlashToast } from "@/features/leads/flash-toast";
import {
  CRM_LABELS,
  SOURCE_LABELS,
  STAGE_LABELS,
  URGENCY_LABELS,
  labelOf,
} from "@/features/leads/labels";
import { NoteForm } from "@/features/leads/note-form";
import { OverrideDialog } from "@/features/leads/override-dialog";
import { QualificationBadge } from "@/features/leads/qualification-badge";
import { ResearchCard } from "@/features/leads/research-card";
import { MODE_NOTE, MEETING_STATUS } from "@/features/calendar/labels";
import { MeetingActions } from "@/features/calendar/meeting-actions";
import { meetingWhen } from "@/features/calendar/meeting-summary";
import { ScheduleMeetingButton } from "@/features/calendar/schedule-dialog";
import { CrmSyncButton } from "@/features/leads/crm-sync-button";
import { JobPoller, QualifyButton } from "@/features/leads/qualify-button";
import {
  BulletList,
  ConfidenceBadge,
  ScoreBreakdown,
  SimulatedNote,
} from "@/features/leads/score-breakdown";
import { requireMember, type Ctx } from "@/lib/auth/session";
import { AppError } from "@/lib/db/errors";
import { formatTimeAgo } from "@/lib/format/time";
import { nextWorkday } from "@/lib/calendar/slots";
import { calendarInfo, listLeadAppointments } from "@/services/calendar/scheduling";
import { getCrmSyncState, type CrmSyncState } from "@/services/crm/sync";
import { getLeadDetail, type LeadDetail } from "@/services/leads/detail";
import { addNoteAction, overrideScoreAction } from "../actions";
import { DraftRequest } from "@/features/email/draft-request";
import { draftStatusMeta } from "@/features/email/labels";
import type { Tone } from "@/lib/email/tones";
import { defaultTone } from "@/services/email/drafts";

export const metadata: Metadata = { title: "Lead" };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default function LeadPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<LeadSkeleton />}>
      <LeadView params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const dateTime = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });
const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 4,
  maximumFractionDigits: 4,
});

function Time({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} title={dateTime.format(new Date(iso))} className="tabular-nums">
      {formatTimeAgo(iso)}
    </time>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_1fr] gap-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

const Unknown = () => <span className="text-muted-foreground">Unknown</span>;

async function LeadView({ params, searchParams }: Props) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const ctx = await requireMember("data.view");
  const [lead, tone] = await Promise.all([
    getLeadDetail(ctx, id).catch((error) => {
      if (error instanceof AppError && error.kind === "not_found") notFound();
      throw error;
    }),
    defaultTone(ctx),
  ]);
  const canWrite = ctx.can("leads.write");
  const flash =
    query.created === "1"
      ? query.qualify === "failed"
        ? { kind: "error" as const, message: "Lead created, but qualification could not start." }
        : { kind: "success" as const, message: "Lead created." }
      : query.saved === "1"
        ? { kind: "success" as const, message: "Changes saved." }
        : null;

  return (
    <div className="grid gap-6" data-lead-id={lead.id}>
      {flash ? <FlashToast {...flash} /> : null}
      <JobPoller active={!!lead.activeJob || !!lead.draftJob} />
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid min-w-0 gap-1.5">
          <h1 className="text-2xl font-semibold tracking-tight break-words">{lead.fullName}</h1>
          <p className="text-sm text-muted-foreground">
            {[lead.jobTitle, lead.companyName].filter(Boolean).join(" · ") || lead.email}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <QualificationBadge value={lead.qualification} />
            <Badge variant="outline">{labelOf(STAGE_LABELS, lead.pipelineStage)}</Badge>
            {lead.archivedAt ? <Badge variant="neutral">Archived</Badge> : null}
            {ctx.isDemo ? <Badge variant="simulated">Demo data</Badge> : null}
          </div>
        </div>
        {canWrite ? (
          <div className="flex flex-wrap gap-2">
            {!lead.archivedAt && ctx.can("ai.run") ? (
              <QualifyButton
                leadId={lead.id}
                running={!!lead.activeJob}
                hasScore={lead.aiScore !== null}
              />
            ) : null}
            {!lead.archivedAt ? (
              <Button variant="outline" asChild>
                <Link href={`/app/leads/${lead.id}/edit`}>
                  <Pencil aria-hidden />
                  Edit
                </Link>
              </Button>
            ) : null}
            <ArchiveLeadButton leadId={lead.id} archived={!!lead.archivedAt} />
          </div>
        ) : null}
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-6">
          <QualificationCard lead={lead} ctx={ctx} />
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Automation runs</h2>
              </CardTitle>
              <CardDescription>Each step of the workflows that touched this lead.</CardDescription>
            </CardHeader>
            <CardContent>
              <ExecutionList executions={lead.executions} />
            </CardContent>
          </Card>
          <NotesCard lead={lead} canWrite={canWrite} />
          <TimelineCard lead={lead} />
        </div>
        <div className="grid content-start gap-6">
          <ContactCard lead={lead} />
          <CompanyCard lead={lead} />
          <ResearchCard
            data={{
              leadId: lead.id,
              company: lead.company,
              sources: lead.research,
              run: lead.researchRun,
              running: !!lead.activeJob,
              canRefresh: canWrite && ctx.can("ai.run") && !lead.archivedAt,
            }}
          />
          <CrmCard lead={lead} ctx={ctx} />
          <EmailsCard lead={lead} ctx={ctx} tone={tone} />
          <MeetingsCard lead={lead} ctx={ctx} />
          <UsageCard lead={lead} />
        </div>
      </div>
    </div>
  );
}

function QualificationCard({ lead, ctx }: { lead: LeadDetail; ctx: Ctx }) {
  const latest = lead.assessments[0];
  const latestAi = lead.assessments.find((a) => a.kind === "ai");
  const override = latest?.kind === "override" ? latest : null;

  if (!latestAi) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>AI qualification</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          {lead.activeJob ? (
            <p className="flex items-center gap-2 text-sm" role="status">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Qualifying this lead…
            </p>
          ) : lead.qualification === "needs_review" ? (
            <p className="flex items-start gap-2 text-sm text-warning-strong">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              The last qualification attempt could not produce a usable assessment. Review this lead
              by hand or try again.
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Not qualified yet. Qualification scores the lead in five categories and cites the
              evidence for each score; the total is computed by the app, not the model.
            </p>
          )}
        </CardContent>
      </Card>
    );
  }

  const effective = override ?? latestAi;
  return (
    <Card data-testid="qualification">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Sparkles className="size-4 text-ai" aria-hidden />
          <h2>AI qualification</h2>
        </CardTitle>
        <CardDescription>
          Assessed <Time iso={latestAi.createdAt} />
        </CardDescription>
        {ctx.can("score.override") && !lead.archivedAt ? (
          <CardAction>
            <OverrideDialog
              action={overrideScoreAction.bind(null, latestAi.id)}
              currentScore={effective.totalScore}
            />
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent className="grid gap-6">
        {lead.activeJob ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            Re-qualifying… the assessment below is the previous one.
          </p>
        ) : null}
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <div>
            <p className="text-xs text-muted-foreground">
              {override ? "Score (overridden)" : "Score"}
            </p>
            <p className="text-4xl font-semibold tabular-nums" data-score={effective.totalScore}>
              {effective.totalScore}
              <span className="text-base font-normal text-muted-foreground"> / 100</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 pb-1">
            <QualificationBadge
              value={latestAi.needsReview && !override ? "needs_review" : effective.label}
            />
            <ConfidenceBadge value={latestAi.confidence} />
            {latestAi.isSimulated ? <Badge variant="simulated">Simulated</Badge> : null}
          </div>
        </div>

        {override ? (
          <div className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
            <p>
              An admin set the score to{" "}
              <span className="font-medium tabular-nums">{override.totalScore}</span> (AI score was{" "}
              <span className="tabular-nums">{latestAi.totalScore}</span>).
            </p>
            {override.overrideReason ? (
              <p className="mt-1 text-muted-foreground">Reason: {override.overrideReason}</p>
            ) : null}
          </div>
        ) : null}

        {latestAi.needsReview && !override ? (
          <p className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning-subtle px-3 py-2 text-sm text-warning-strong">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            Needs human review: the model had low confidence or too much was unknown to trust the
            score.
          </p>
        ) : null}

        {latestAi.summary ? <p className="text-sm">{latestAi.summary}</p> : null}

        {latestAi.nextAction ? (
          <div className="flex items-start gap-2 rounded-md border border-ai/25 bg-ai-subtle px-3 py-2 text-sm">
            <ArrowRight className="mt-0.5 size-4 shrink-0 text-ai" aria-hidden />
            <p>
              <span className="font-medium text-ai-strong">Next action: </span>
              {latestAi.nextAction}
            </p>
          </div>
        ) : null}

        {latestAi.categories ? <ScoreBreakdown categories={latestAi.categories} /> : null}

        <div className="grid gap-6 sm:grid-cols-2">
          <section className="grid content-start gap-2">
            <h3 className="text-sm font-medium">Strengths</h3>
            <BulletList items={latestAi.strengths} tone="success" empty="None identified." />
          </section>
          <section className="grid content-start gap-2">
            <h3 className="text-sm font-medium">Risks</h3>
            <BulletList items={latestAi.risks} tone="danger" empty="None identified." />
          </section>
        </div>
        {latestAi.missingInfo.length ? (
          <section className="grid gap-2">
            <h3 className="text-sm font-medium">Missing information</h3>
            <BulletList items={latestAi.missingInfo} />
          </section>
        ) : null}

        <div className="grid gap-1 border-t border-border pt-4">
          <p className="text-xs text-muted-foreground">
            Model <span className="font-mono">{latestAi.model}</span> · prompt{" "}
            <span className="font-mono">{latestAi.promptVersion}</span> · total computed by the app
            from category scores
          </p>
          {latestAi.isSimulated ? (
            <SimulatedNote>
              Simulated: produced by the deterministic fixture provider, not a live AI model. Demo
              workspaces always use it.
            </SimulatedNote>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

function ContactCard({ lead }: { lead: LeadDetail }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Contact</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <dl className="grid gap-2">
          <Fact label="Email">
            <a href={`mailto:${lead.email}`} className="underline-offset-4 hover:underline">
              <EmailText value={lead.email} />
            </a>
          </Fact>
          <Fact label="Phone">
            {lead.phone ?? <span className="text-muted-foreground">Not provided</span>}
          </Fact>
          <Fact label="Job title">
            {lead.jobTitle ?? <span className="text-muted-foreground">Not provided</span>}
          </Fact>
          <Fact label="Source">{labelOf(SOURCE_LABELS, lead.source)}</Fact>
          <Fact label="Received">
            <Time iso={lead.receivedAt} />
          </Fact>
          <Fact label="Urgency">{labelOf(URGENCY_LABELS, lead.urgency)}</Fact>
          <Fact label="Budget">
            {lead.budget ?? <span className="text-muted-foreground">Not stated</span>}
          </Fact>
        </dl>
        {lead.message ? (
          <figure className="grid gap-1">
            <figcaption className="text-xs text-muted-foreground">Submitted message</figcaption>
            <blockquote className="rounded-md border border-border bg-muted px-3 py-2 text-sm whitespace-pre-wrap">
              {lead.message}
            </blockquote>
          </figure>
        ) : null}
      </CardContent>
    </Card>
  );
}

function CompanyCard({ lead }: { lead: LeadDetail }) {
  const c = lead.company;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Company</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {c ? (
          <dl className="grid gap-2">
            <Fact label="Name">{c.name}</Fact>
            <Fact label="Website">
              {c.domain ? (
                <a
                  href={c.websiteUrl ?? `https://${c.domain}`}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="inline-flex items-center gap-1 underline-offset-4 hover:underline"
                >
                  {c.domain}
                  <ExternalLink className="size-3" aria-hidden />
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              ) : (
                <Unknown />
              )}
            </Fact>
            <Fact label="Industry">{c.industry ?? <Unknown />}</Fact>
            <Fact label="Size">{c.sizeBand ? `${c.sizeBand} employees` : <Unknown />}</Fact>
            <Fact label="Location">{c.location ?? <Unknown />}</Fact>
            {c.description ? <Fact label="About">{c.description}</Fact> : null}
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">
            No company linked. Add a website or company name to group this lead.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

const CRM_MODE_NOTE: Record<CrmSyncState["mode"], string> = {
  hubspot: "Syncs to HubSpot.",
  demo: "Simulated in the demo: nothing is sent to HubSpot.",
  not_configured: "Simulated: no HubSpot token is configured, so nothing is sent to HubSpot.",
};

async function CrmCard({ lead, ctx }: { lead: LeadDetail; ctx: Ctx }) {
  const state = await getCrmSyncState(ctx, lead.id);
  const crm = CRM_LABELS[lead.crmSyncStatus] ?? {
    label: lead.crmSyncStatus,
    variant: "neutral" as const,
  };
  const simulatedId = lead.hubspotContactId?.startsWith("sim-") ?? false;
  const canSync = ctx.can("leads.write") && !lead.archivedAt;
  return (
    <Card data-testid="crm-card">
      <CardHeader>
        <CardTitle>
          <h2>CRM</h2>
        </CardTitle>
        {canSync ? (
          <CardAction>
            <CrmSyncButton
              leadId={lead.id}
              running={state.running}
              synced={lead.crmSyncStatus === "synced" || lead.crmSyncStatus === "simulated"}
            />
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent className="grid gap-2 text-sm">
        <JobPoller active={state.running} label="CRM sync in progress" />
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={crm.variant}>{crm.label}</Badge>
          {lead.crmSyncedAt ? (
            <span className="text-xs text-muted-foreground">
              <Time iso={lead.crmSyncedAt} />
            </span>
          ) : null}
        </div>
        {lead.hubspotContactId ? (
          <p className="text-xs text-muted-foreground">
            {simulatedId ? "Simulated contact" : "HubSpot contact"}{" "}
            <span className="font-mono break-all">{lead.hubspotContactId}</span>
          </p>
        ) : null}
        {state.lastError ? (
          <p className="text-xs text-danger-strong" role="status">
            {state.running ? "Retrying: " : ""}
            {state.lastError}
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">
          {CRM_MODE_NOTE[state.mode]} Sends email, name, job title, phone and company only; other
          HubSpot properties are left as they are. Hot and Warm leads sync after qualification.
        </p>
      </CardContent>
    </Card>
  );
}

function EmailsCard({ lead, ctx, tone }: { lead: LeadDetail; ctx: Ctx; tone: Tone }) {
  const canDraft = ctx.can("ai.run") && !lead.archivedAt;
  return (
    <Card data-testid="emails">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Mail className="size-4" aria-hidden />
          <h2>Emails</h2>
        </CardTitle>
        <CardDescription>Drafted by AI, sent only after a person approves them.</CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-4">
        {lead.drafts.length ? (
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-2 text-sm">
            {lead.drafts.map((d) => {
              const meta = draftStatusMeta(d.status, d.deliveryProvider);
              return (
                <li key={d.id} className="flex items-center justify-between gap-2">
                  <Link
                    href={`/app/email?draft=${d.id}`}
                    className="min-w-0 truncate underline-offset-4 hover:underline"
                    title={d.subject}
                  >
                    {d.subject}
                  </Link>
                  <Badge variant={meta.variant} className="shrink-0">
                    {meta.label}
                  </Badge>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No email drafts yet.</p>
        )}
        {lead.draftJob ? (
          <p className="flex items-center gap-2 text-sm" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            Drafting an email…
          </p>
        ) : canDraft ? (
          <DraftRequest leadId={lead.id} defaultTone={tone} running={false} />
        ) : null}
      </CardContent>
    </Card>
  );
}

async function MeetingsCard({ lead, ctx }: { lead: LeadDetail; ctx: Ctx }) {
  const [meetings, info] = await Promise.all([
    listLeadAppointments(ctx, lead.id),
    calendarInfo(ctx),
  ]);
  const canBook = ctx.can("meetings.book") && !lead.archivedAt;
  return (
    <Card data-testid="meetings-card" id="meetings">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CalendarDays className="size-4" aria-hidden />
          <h2>Meetings</h2>
        </CardTitle>
        {canBook ? (
          <CardAction>
            <ScheduleMeetingButton
              leadId={lead.id}
              leadName={lead.fullName}
              timeZone={info.timeZone}
              mode={info.mode}
              initialDate={nextWorkday(info.timeZone)}
            />
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent className="grid gap-3">
        <JobPoller
          active={meetings.some((m) => m.status === "proposed")}
          label="Booking in progress"
        />
        {meetings.length ? (
          <ul className="grid gap-3 text-sm">
            {meetings.map((m) => {
              const status = MEETING_STATUS[m.status] ?? {
                label: m.status,
                variant: "neutral" as const,
              };
              return (
                <li key={m.id} className="grid gap-1.5" data-meeting-id={m.id}>
                  <span className="font-medium break-words">{m.title}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {meetingWhen(m.startsAt, m.endsAt, info.timeZone)}
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={status.variant}>{status.label}</Badge>
                    {m.provider === "simulated" ? (
                      <Badge variant="simulated">Simulated</Badge>
                    ) : null}
                  </span>
                  {m.lastError && m.status !== "confirmed" ? (
                    <p
                      className={
                        m.status === "needs_review" || m.status === "failed"
                          ? "text-xs text-danger-strong"
                          : "text-xs text-muted-foreground"
                      }
                    >
                      {m.lastError}
                    </p>
                  ) : null}
                  {canBook ? (
                    <MeetingActions meeting={m} timeZone={info.timeZone} mode={info.mode} />
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No meetings booked.</p>
        )}
        <p className="text-xs text-muted-foreground">{MODE_NOTE[info.mode]}</p>
      </CardContent>
    </Card>
  );
}

function UsageCard({ lead }: { lead: LeadDetail }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>AI usage</h2>
        </CardTitle>
        <CardDescription>Costs are estimates; simulated calls cost nothing.</CardDescription>
      </CardHeader>
      <CardContent>
        {lead.usage.length ? (
          <ul className="grid gap-3 text-xs" data-testid="ai-usage">
            {lead.usage.map((u) => (
              <li key={u.id} className="grid gap-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono">{u.model}</span>
                  {u.isSimulated ? <Badge variant="simulated">Simulated</Badge> : null}
                  {!u.success ? <Badge variant="danger">{u.errorCode ?? "Failed"}</Badge> : null}
                </div>
                <p className="text-muted-foreground tabular-nums">
                  {u.inputTokens.toLocaleString("en-US")} in ·{" "}
                  {u.outputTokens.toLocaleString("en-US")} out
                  {u.isSimulated ? " (estimated)" : ""} ·{" "}
                  {u.isSimulated
                    ? "$0.00"
                    : u.pricingVersion
                      ? `${usd.format(u.estimatedCostUsd)} est.`
                      : "cost unknown"}
                  {u.latencyMs !== null
                    ? ` · ${u.latencyMs.toLocaleString("en-US")} ms measured`
                    : ""}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No AI calls for this lead yet.</p>
        )}
      </CardContent>
    </Card>
  );
}

function NotesCard({ lead, canWrite }: { lead: LeadDetail; canWrite: boolean }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Notes</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        {canWrite && !lead.archivedAt ? (
          <NoteForm action={addNoteAction.bind(null, lead.id)} />
        ) : null}
        {lead.notes.length ? (
          <ul className="grid gap-3">
            {lead.notes.map((n) => (
              <li key={n.id} className="grid gap-1 rounded-md border border-border px-3 py-2">
                <p className="text-sm whitespace-pre-wrap">{n.body}</p>
                <p className="text-xs text-muted-foreground">
                  {n.isYou ? "You" : (n.author ?? "Former member")} · <Time iso={n.createdAt} />
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No notes yet.</p>
        )}
      </CardContent>
    </Card>
  );
}

type TimelineItem = { id: string; at: string; title: string; detail?: string | null };

function TimelineCard({ lead }: { lead: LeadDetail }) {
  const items: TimelineItem[] = [
    {
      id: "received",
      at: lead.receivedAt,
      title: `Lead received (${labelOf(SOURCE_LABELS, lead.source)})`,
    },
    ...lead.stageEvents.map((e) => ({
      id: `stage-${e.id}`,
      at: e.createdAt,
      title: `Stage: ${e.fromStage ? `${labelOf(STAGE_LABELS, e.fromStage)} → ` : ""}${labelOf(STAGE_LABELS, e.toStage)}`,
      // Seeded sample history has no actor; every real move records who made it.
      detail: [e.isYou ? "By you" : e.actor ? `By ${e.actor}` : "Sample data", e.reason]
        .filter(Boolean)
        .join(" · "),
    })),
    ...lead.assessments.map((a) => ({
      id: `assessment-${a.id}`,
      at: a.createdAt,
      title:
        a.kind === "override"
          ? `Score overridden to ${a.totalScore}`
          : `AI qualification: ${a.totalScore} (${a.needsReview ? "needs review" : a.label})${a.isSimulated ? " · simulated" : ""}`,
      detail: a.kind === "override" ? a.overrideReason : null,
    })),
    ...lead.drafts.map((d) => ({
      id: `draft-${d.id}`,
      at: d.createdAt,
      title: `Email draft: ${d.subject}`,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Timeline</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="ml-1 grid gap-3 border-l border-border pl-4">
          {items.map((item) => (
            <li key={item.id} className="relative grid gap-0.5 text-sm">
              <span
                aria-hidden
                className="absolute top-1.5 -left-[1.3rem] size-2 rounded-full bg-border-strong"
              />
              <span>{item.title}</span>
              {item.detail ? (
                <span className="text-xs text-muted-foreground">{item.detail}</span>
              ) : null}
              <span className="text-xs text-muted-foreground">
                <Time iso={item.at} />
              </span>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

function LeadSkeleton() {
  return (
    <div className="grid gap-6" role="status" aria-busy aria-label="Loading lead">
      <div className="flex items-start justify-between gap-4">
        <div className="grid gap-2">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-5 w-32" />
        </div>
        <Skeleton className="h-9 w-64" />
      </div>
      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Skeleton className="h-[32rem] w-full" />
        <div className="grid content-start gap-6">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      </div>
    </div>
  );
}
