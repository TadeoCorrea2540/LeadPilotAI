import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CircleAlert,
  Inbox,
  Loader2,
  MailCheck,
  MailQuestion,
  MailX,
  TriangleAlert,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { RelativeTime } from "@/components/relative-time";
import { EmailText } from "@/components/email-text";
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
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { DraftEditor } from "@/features/email/draft-editor";
import { DraftRequest } from "@/features/email/draft-request";
import { draftStatusMeta } from "@/features/email/labels";
import { ResolveDelivery } from "@/features/email/resolve-delivery";
import { QualificationBadge } from "@/features/leads/qualification-badge";
import { JobPoller } from "@/features/leads/qualify-button";
import { STAGE_LABELS, labelOf, type QualificationKey } from "@/features/leads/labels";
import { requireMember, type Ctx } from "@/lib/auth/session";
import { AppError } from "@/lib/db/errors";
import { TONE_META } from "@/lib/email/tones";
import { hasBlockingFlags } from "@/lib/email/validate";
import { cn } from "@/lib/utils";
import { recordId } from "@/lib/validation/ids";
import {
  EMAIL_TABS,
  defaultTone,
  deliveryMode,
  getDraftDetail,
  isEmailTab,
  listDrafts,
  tabForStatus,
  type DraftDetail,
  type DraftListItem,
  type EmailTab,
} from "@/services/email/drafts";

export const metadata: Metadata = { title: "Email Center" };

type Props = { searchParams: Promise<{ tab?: string | string[]; draft?: string | string[] }> };

export default function EmailPage({ searchParams }: Props) {
  return (
    <Suspense fallback={<EmailSkeleton />}>
      <EmailCenter searchParams={searchParams} />
    </Suspense>
  );
}

const EMPTY: Record<EmailTab, { title: string; description: string }> = {
  pending: {
    title: "Nothing waiting for approval",
    description: "Draft a follow-up from any lead's page; it lands here for review.",
  },
  approved: {
    title: "No approved drafts waiting to be sent",
    description: "Approved drafts stay here until someone sends them.",
  },
  sent: {
    title: "No emails sent yet",
    description: "Sent emails and their delivery details appear here.",
  },
  rejected: {
    title: "No rejected drafts",
    description: "Drafts you reject are kept here with the reason.",
  },
  failed: {
    title: "No failed sends",
    description:
      "If a provider refuses an email, or its delivery can't be confirmed, it appears here.",
  },
};

async function loadSelected(ctx: Ctx, id: string | null) {
  if (!id) return null;
  return getDraftDetail(ctx, id).catch((error) => {
    if (error instanceof AppError && error.kind === "not_found") return null;
    throw error;
  });
}

async function EmailCenter({ searchParams }: Props) {
  const query = await searchParams;
  const ctx = await requireMember("data.view");
  const draftParam =
    typeof query.draft === "string" && recordId.safeParse(query.draft).success ? query.draft : null;
  const explicit = await loadSelected(ctx, draftParam);
  const tab: EmailTab = isEmailTab(query.tab)
    ? query.tab
    : explicit
      ? tabForStatus(explicit.status)
      : "pending";
  const [{ items, counts }, mode, tone] = await Promise.all([
    listDrafts(ctx, tab),
    Promise.resolve(deliveryMode(ctx)),
    defaultTone(ctx),
  ]);
  // On wide screens the first draft opens by default; on phones the list shows first.
  const selected = explicit ?? (items[0] ? await loadSelected(ctx, items[0].id) : null);
  const working = !!selected?.activeJob || selected?.status === "sending";

  return (
    <div>
      <JobPoller active={working} label="Email job in progress" />
      <PageHeader
        title="Email Center"
        description="AI-drafted follow-ups. Nothing is sent until a person approves the exact version."
        actions={
          <>
            {ctx.isDemo ? <Badge variant="simulated">Demo data</Badge> : null}
            <Badge
              variant={mode === "gmail" ? "info" : "simulated"}
              title={
                mode === "gmail"
                  ? "Approved emails are sent through Gmail to allow-listed test recipients."
                  : "Approved emails are recorded as sent but never transmitted."
              }
            >
              {mode === "gmail" ? "Delivery: Gmail (test recipients)" : "Delivery: simulated"}
            </Badge>
          </>
        }
      />
      <nav
        aria-label="Email status"
        className="mb-4 flex gap-1 overflow-x-auto border-b border-border"
      >
        {(Object.keys(EMAIL_TABS) as EmailTab[]).map((t) => (
          <Link
            key={t}
            href={`/app/email?tab=${t}`}
            aria-current={tab === t ? "page" : undefined}
            className={cn(
              "-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors",
              tab === t
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {EMAIL_TABS[t].label}
            <span className="rounded-sm bg-muted px-1.5 text-xs text-muted-foreground tabular-nums">
              {counts[t]}
            </span>
          </Link>
        ))}
      </nav>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <section
          aria-label={`${EMAIL_TABS[tab].label} drafts`}
          className={cn(draftParam && "hidden lg:block")}
        >
          {items.length ? (
            <ul className="grid grid-cols-[minmax(0,1fr)] gap-2">
              {items.map((item) => (
                <DraftListRow
                  key={item.id}
                  item={item}
                  tab={tab}
                  selected={item.id === selected?.id}
                  // Without ?draft the first draft only opens on wide screens.
                  wideOnly={!explicit}
                />
              ))}
            </ul>
          ) : (
            <Empty className="border border-border bg-card py-14">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Inbox aria-hidden />
                </EmptyMedia>
                <EmptyTitle>{EMPTY[tab].title}</EmptyTitle>
                <EmptyDescription>{EMPTY[tab].description}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </section>

        {selected ? (
          <div className={cn("min-w-0", !draftParam && "hidden lg:block")}>
            <Link
              href={`/app/email?tab=${tab}`}
              className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground lg:hidden"
            >
              <ArrowLeft className="size-4" aria-hidden />
              Back to {EMAIL_TABS[tab].label.toLowerCase()}
            </Link>
            <DraftPanel draft={selected} ctx={ctx} mode={mode} defaultTone={tone} />
          </div>
        ) : draftParam ? (
          <p className="text-sm text-muted-foreground">That draft no longer exists.</p>
        ) : null}
      </div>
    </div>
  );
}

function DraftListRow({
  item,
  tab,
  selected,
  wideOnly,
}: {
  item: DraftListItem;
  tab: EmailTab;
  selected: boolean;
  wideOnly: boolean;
}) {
  const status = draftStatusMeta(item.status);
  return (
    <li>
      <Link
        href={`/app/email?tab=${tab}&draft=${item.id}`}
        aria-current={selected && !wideOnly ? "true" : undefined}
        className={cn(
          "grid gap-1.5 rounded-lg border border-border bg-card p-3 transition-colors hover:border-border-strong",
          selected &&
            (wideOnly
              ? "lg:border-primary lg:ring-1 lg:ring-primary"
              : "border-primary ring-1 ring-primary"),
        )}
      >
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">{item.leadName}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {item.company ?? "No company"}
            </span>
          </span>
          <span className="shrink-0 text-xs text-muted-foreground">
            <RelativeTime iso={item.sentAt ?? item.updatedAt} />
          </span>
        </span>
        <span className="truncate text-sm" title={item.subject}>
          {item.subject}
        </span>
        <span className="line-clamp-2 text-xs text-muted-foreground">{item.preview}</span>
        <span className="flex flex-wrap items-center gap-1.5">
          {EMAIL_TABS[tab].statuses.length > 1 ? (
            <Badge variant={status.variant} dot>
              {status.label}
            </Badge>
          ) : null}
          <Badge variant="outline">{TONE_META[item.tone].label}</Badge>
          <Badge variant="neutral">v{item.version}</Badge>
          {item.flags ? (
            <Badge variant={item.blocking ? "danger" : "warning"}>{item.flags} to check</Badge>
          ) : null}
          {item.status === "sent" && item.deliverySimulated ? (
            <Badge variant="simulated">Simulated send</Badge>
          ) : item.isSimulated ? (
            <Badge variant="simulated">Simulated draft</Badge>
          ) : null}
        </span>
      </Link>
    </li>
  );
}

/** Provider and RPC messages come with or without a final period. */
const sentence = (text: string | null) =>
  !text ? "" : /[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`;

function StatusCallout({ draft, canAct }: { draft: DraftDetail; canAct: boolean }) {
  const box = "flex items-start gap-2 rounded-md border px-3 py-2 text-sm";
  switch (draft.status) {
    case "sending":
      return (
        <p className={cn(box, "border-info/25 bg-info-subtle text-info-strong")} role="status">
          <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin" aria-hidden />
          Sending version {draft.version}…
        </p>
      );
    case "sent":
      return (
        <p className={cn(box, "border-success/25 bg-success-subtle text-success-strong")}>
          <MailCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            {draft.deliveryProvider === "simulated" ? "Simulated send recorded" : "Sent via Gmail"}{" "}
            {draft.sentAt ? <RelativeTime iso={draft.sentAt} /> : null}.
            {draft.deliveryProvider === "simulated"
              ? " Nothing was transmitted; no email reached the lead."
              : draft.providerMessageId
                ? ` Gmail message id ${draft.providerMessageId}.`
                : ""}
            {draft.lastError ? ` ${sentence(draft.lastError)}` : ""}
          </span>
        </p>
      );
    case "delivery_unknown":
      return (
        <div
          className={cn(box, "grid gap-2 border-warning/30 bg-warning-subtle text-warning-strong")}
        >
          <p className="flex items-start gap-2">
            <MailQuestion className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              We can&apos;t tell whether this email went out. {sentence(draft.lastError)} It will
              not be retried automatically: check the Sent folder of the sending account, then
              record what happened.
            </span>
          </p>
          {canAct ? <ResolveDelivery draftId={draft.id} /> : null}
        </div>
      );
    case "failed":
      return (
        <p className={cn(box, "border-danger/25 bg-danger-subtle text-danger-strong")}>
          <MailX className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            {sentence(draft.lastError ?? "The send failed")} Nothing was sent. You can fix the cause
            and send the approved version again, or edit it (which needs a new approval).
          </span>
        </p>
      );
    case "rejected": {
      const reason = draft.history.find((h) => h.kind === "rejected")?.detail;
      return (
        <p className={cn(box, "border-border bg-muted text-muted-foreground")}>
          <MailX className="mt-0.5 size-4 shrink-0" aria-hidden />
          Rejected{reason ? `: ${reason}` : "."} Edit or regenerate it to send it back for approval.
        </p>
      );
    }
    case "approved": {
      const approval = draft.history.find((h) => h.kind === "approved");
      return (
        <p className={cn(box, "border-info/25 bg-info-subtle text-info-strong")}>
          <MailCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          Version {draft.version} approved{approval?.actor ? ` by ${approval.actor}` : ""} for{" "}
          {approval?.recipient ?? draft.lead.email}. Any edit revokes the approval.
        </p>
      );
    }
    default:
      return null;
  }
}

function DraftPanel({
  draft,
  ctx,
  mode,
  defaultTone,
}: {
  draft: DraftDetail;
  ctx: Ctx;
  mode: "simulated" | "gmail";
  defaultTone: DraftDetail["tone"];
}) {
  const status = draftStatusMeta(draft.status, draft.deliveryProvider);
  const canAct = ctx.can("email.approve") && !draft.lead.archived;
  const regenerable =
    ctx.can("ai.run") &&
    !draft.lead.archived &&
    ["pending_approval", "approved", "rejected", "failed"].includes(draft.status);
  const showFlags =
    draft.flags.length > 0 && !["sent", "sending", "delivery_unknown"].includes(draft.status);

  return (
    <div className="grid gap-6 2xl:grid-cols-[minmax(0,1fr)_18rem]" data-draft-id={draft.id}>
      <Card>
        <CardHeader>
          <CardTitle className="break-words">
            <h2>Email to {draft.lead.fullName}</h2>
          </CardTitle>
          <CardDescription className="break-words">
            To: <EmailText value={draft.lead.email} />
            {draft.lead.archived ? " · lead archived" : ""}
          </CardDescription>
          <CardAction>
            <Badge variant={status.variant} dot>
              {status.label}
            </Badge>
          </CardAction>
        </CardHeader>
        <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="neutral">Version {draft.version}</Badge>
            <Badge variant="outline">{TONE_META[draft.tone].label} tone</Badge>
            {draft.isSimulated ? <Badge variant="simulated">Simulated draft</Badge> : null}
          </div>
          <StatusCallout draft={draft} canAct={canAct} />
          {showFlags ? (
            <div
              className={cn(
                "grid gap-2 rounded-md border px-3 py-2 text-sm",
                hasBlockingFlags(draft.flags)
                  ? "border-danger/25 bg-danger-subtle"
                  : "border-warning/30 bg-warning-subtle",
              )}
            >
              <p className="font-medium text-foreground">
                Check before approving ({draft.flags.length})
              </p>
              <ul className="grid gap-1.5">
                {draft.flags.map((f, i) => (
                  <li key={i} className="flex items-start gap-2">
                    {f.severity === "error" ? (
                      <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
                    ) : (
                      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                    )}
                    <span>
                      <span className="sr-only">
                        {f.severity === "error" ? "Must fix: " : "Check: "}
                      </span>
                      {f.message}
                      {f.excerpt && f.excerpt !== f.message ? (
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          “{f.excerpt}”
                        </span>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <DraftEditor
            key={`${draft.id}:${draft.version}:${draft.status}`}
            draft={{
              id: draft.id,
              subject: draft.subject,
              body: draft.body,
              version: draft.version,
              contentHash: draft.contentHash,
              status: draft.status,
              blocking: hasBlockingFlags(draft.flags),
            }}
            recipient={{ name: draft.lead.fullName, email: draft.lead.email }}
            canEdit={canAct}
            deliverySimulated={mode === "simulated"}
          />
          {regenerable ? (
            <div className="grid gap-2 border-t border-border pt-4">
              <p className="text-sm text-muted-foreground">
                Not right? Regenerate it, optionally in another tone. You get a new version to
                review.
              </p>
              <DraftRequest
                leadId={draft.lead.id}
                draftId={draft.id}
                defaultTone={draft.tone ?? defaultTone}
                running={draft.activeJob?.type === "ai.email_draft"}
                revokesApproval={draft.status === "approved"}
              />
            </div>
          ) : null}
          <p className="text-xs text-muted-foreground">
            {draft.model ? (
              <>
                Model <code className="font-mono">{draft.model}</code> · prompt{" "}
                <code className="font-mono">{draft.promptVersion}</code>
                {draft.isSimulated
                  ? " · written by the deterministic fixture provider, not a live AI model."
                  : "."}
              </>
            ) : (
              "Written by a person."
            )}
          </p>
        </CardContent>
      </Card>

      <div className="grid content-start gap-6">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Lead</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            <div>
              <Link
                href={`/app/leads/${draft.lead.id}`}
                className="font-medium underline-offset-4 hover:underline"
              >
                {draft.lead.fullName}
              </Link>
              <p className="text-muted-foreground">
                {[draft.lead.jobTitle, draft.lead.company].filter(Boolean).join(" · ") || "—"}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <QualificationBadge value={draft.lead.qualification as QualificationKey} />
              {draft.lead.score !== null ? (
                <Badge variant="neutral">Score {draft.lead.score}</Badge>
              ) : null}
              <Badge variant="outline">{labelOf(STAGE_LABELS, draft.lead.stage)}</Badge>
            </div>
            {draft.lead.message ? (
              <blockquote className="rounded-md border border-border bg-muted/40 p-2.5 text-sm break-words whitespace-pre-wrap">
                {draft.lead.message}
              </blockquote>
            ) : null}
            {draft.assessment?.nextAction ? (
              <p>
                <span className="font-medium">Suggested next action: </span>
                {draft.assessment.nextAction}
                {draft.assessment.simulated ? (
                  <Badge variant="simulated" className="ml-1.5 align-middle">
                    Simulated
                  </Badge>
                ) : null}
              </p>
            ) : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>History</h2>
            </CardTitle>
            <CardDescription>
              Approvals and sends are recorded and can&apos;t be edited.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {draft.history.length ? (
              <ol className="grid gap-3 text-sm">
                {draft.history.map((h) => (
                  <li key={h.id} className="grid gap-0.5">
                    <span className="font-medium">
                      {h.kind === "send"
                        ? `Send · ${h.detail}`
                        : `${h.kind.charAt(0).toUpperCase()}${h.kind.slice(1)}`}
                      {h.version ? ` · v${h.version}` : ""}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {h.actor ??
                        // Only seeded approvals lack an approver; real ones always have one.
                        (h.kind === "approved" || h.kind === "rejected"
                          ? "Sample data"
                          : "System")}{" "}
                      · <RelativeTime iso={h.at} />
                      {h.recipient && h.kind === "approved" ? ` · to ${h.recipient}` : ""}
                    </span>
                    {h.detail && h.kind !== "send" ? (
                      <span className="text-xs text-muted-foreground">{h.detail}</span>
                    ) : null}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-muted-foreground">No decisions yet.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function EmailSkeleton() {
  return (
    <div className="grid gap-4" role="status" aria-busy aria-label="Loading emails">
      <div className="grid gap-2">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="h-9 w-full max-w-xl" />
      <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
        <div className="grid content-start gap-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
        <Skeleton className="hidden h-[32rem] w-full lg:block" />
      </div>
    </div>
  );
}
