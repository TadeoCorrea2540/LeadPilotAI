import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { ArrowLeft, Inbox, MailX } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { CheckInboxButton } from "@/features/leads/check-inbox-button";
import { CsvImport } from "@/features/leads/csv-import";
import { INBOUND_STATUS, INBOX_MODE_NOTE } from "@/features/leads/import-labels";
import { JobPoller } from "@/features/leads/qualify-button";
import { requireMember } from "@/lib/auth/session";
import { formatTimeAgo } from "@/lib/format/time";
import { cn } from "@/lib/utils";
import {
  activeInboxCheck,
  inboxInfo,
  listInboundMessages,
  POLL_INTERVAL_MINUTES,
} from "@/services/ingestion/gmail";

export const metadata: Metadata = { title: "Import leads" };

type Source = "gmail" | "csv";
type Props = { searchParams: Promise<{ source?: string | string[] }> };

const SOURCES: { key: Source; label: string }[] = [
  { key: "gmail", label: "Gmail" },
  { key: "csv", label: "CSV file" },
];

export default function ImportLeadsPage({ searchParams }: Props) {
  return (
    <div>
      <PageHeader
        title="Import leads"
        description="Bring in leads from a Gmail label or a CSV file. Existing leads are matched by email and left alone."
        actions={
          <Button asChild variant="ghost">
            <Link href="/app/leads">
              <ArrowLeft aria-hidden />
              Leads
            </Link>
          </Button>
        }
      />
      <Suspense fallback={<ImportSkeleton />}>
        <ImportContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ImportContent({ searchParams }: Props) {
  const source: Source = (await searchParams).source === "csv" ? "csv" : "gmail";
  const ctx = await requireMember("leads.write");
  return (
    <>
      <nav aria-label="Import source" className="mb-4 flex gap-1 border-b border-border">
        {SOURCES.map((s) => (
          <Link
            key={s.key}
            href={s.key === "gmail" ? "/app/leads/import" : "/app/leads/import?source=csv"}
            aria-current={source === s.key ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors",
              source === s.key
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {s.label}
          </Link>
        ))}
      </nav>
      {source === "gmail" ? (
        <GmailSection />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>CSV file</h2>
            </CardTitle>
            <CardDescription>
              Every row is checked before anything is written. Only valid rows are imported.
              {ctx.isDemo ? " Demo workspaces hold up to 200 leads." : null}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CsvImport />
          </CardContent>
        </Card>
      )}
    </>
  );
}

async function GmailSection() {
  const ctx = await requireMember("leads.write");
  const info = inboxInfo(ctx);
  if (info.mode === "not_configured") {
    return (
      <Card>
        <CardContent>
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <MailX aria-hidden />
              </EmptyMedia>
              <EmptyTitle>Gmail ingestion is off</EmptyTitle>
              <EmptyDescription>
                {INBOX_MODE_NOTE.not_configured} Set <code>GMAIL_INGEST_LABEL</code> and{" "}
                <code>GMAIL_INGEST_WORKSPACE_ID</code> with Google credentials that have the{" "}
                <code>gmail.readonly</code> scope. Until then, use a CSV file.
              </EmptyDescription>
            </EmptyHeader>
            <Button asChild variant="outline">
              <Link href="/app/leads/import?source=csv">Import a CSV file</Link>
            </Button>
          </Empty>
        </CardContent>
      </Card>
    );
  }

  const [messages, activeJob] = await Promise.all([
    listInboundMessages(ctx),
    activeInboxCheck(ctx),
  ]);
  const now = new Date();
  return (
    <Card>
      <CardHeader className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid min-w-0 gap-1.5">
          <CardTitle className="flex flex-wrap items-center gap-2">
            <h2>Gmail inbox</h2>
            {info.mode === "demo" ? (
              <Badge variant="simulated">Simulated · sample inbox</Badge>
            ) : (
              <Badge variant="info">Label: {info.label}</Badge>
            )}
          </CardTitle>
          <CardDescription>
            {INBOX_MODE_NOTE[info.mode]}
            {info.mode === "gmail"
              ? ` Checked every ${POLL_INTERVAL_MINUTES} minutes when the cron is running.`
              : null}{" "}
            New leads are queued for AI qualification.
          </CardDescription>
        </div>
        <CheckInboxButton running={activeJob !== null} />
      </CardHeader>
      <CardContent>
        <JobPoller active={activeJob !== null} label="Checking the inbox" />
        {messages.length === 0 ? (
          <Empty className="border border-border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Inbox aria-hidden />
              </EmptyMedia>
              <EmptyTitle>No messages read yet</EmptyTitle>
              <EmptyDescription>
                Check the inbox to read the newest messages in the label. Each message is read once.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul
            className="grid divide-y divide-border rounded-lg border border-border"
            data-testid="inbound-messages"
          >
            {messages.map((m) => {
              const status = INBOUND_STATUS[m.status]!;
              return (
                <li key={m.id} className="grid gap-1 p-3 sm:grid-cols-[1fr_auto] sm:gap-x-4">
                  <div className="grid min-w-0 gap-0.5">
                    <p className="truncate text-sm font-medium">{m.subject || "(no subject)"}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {m.fromName ? `${m.fromName} · ` : null}
                      {m.fromEmail ?? "unknown sender"}
                      {m.receivedAt ? ` · ${formatTimeAgo(m.receivedAt, now)}` : null}
                    </p>
                    {m.reason ? <p className="text-xs text-muted-foreground">{m.reason}</p> : null}
                  </div>
                  <div className="flex items-center gap-2 sm:justify-end">
                    <Badge variant={status.variant}>{status.label}</Badge>
                    {m.leadId ? (
                      <Link
                        href={`/app/leads/${m.leadId}`}
                        className="text-sm font-medium text-primary-strong underline-offset-4 hover:underline"
                      >
                        View lead
                      </Link>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function ImportSkeleton() {
  return (
    <div className="grid gap-4" role="status" aria-busy aria-label="Loading import">
      <Skeleton className="h-9 w-48" />
      <Skeleton className="h-80 w-full" />
    </div>
  );
}
