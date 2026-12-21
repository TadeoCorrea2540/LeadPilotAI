import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import {
  BookOpen,
  Building2,
  CalendarDays,
  Check,
  CircleAlert,
  Mail,
  Minus,
  Sparkles,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { RelativeTime } from "@/components/relative-time";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  INTEGRATION_DOCS_URL,
  integrationStatus,
  PROVIDER_DESCRIPTIONS,
  PROVIDER_DOCS_ANCHOR,
  PROVIDER_LABELS,
} from "@/features/integrations/labels";
import { TestConnectionButton } from "@/features/integrations/test-button";
import { JobPoller } from "@/features/leads/qualify-button";
import { requireMember } from "@/lib/auth/session";
import { listIntegrations, type IntegrationCard } from "@/services/integrations/integrations";

export const metadata: Metadata = { title: "Integrations" };

const ICONS: Record<string, LucideIcon> = {
  anthropic: Sparkles,
  gmail: Mail,
  google_calendar: CalendarDays,
  hubspot: Building2,
  n8n: Workflow,
};

export default function IntegrationsPage() {
  return (
    <div>
      <PageHeader
        title="Integrations"
        description="Each service's status, from this server's configuration and the last connection test. Credentials stay in server environment variables and are never shown."
      />
      <Suspense fallback={<IntegrationsSkeleton />}>
        <IntegrationsContent />
      </Suspense>
    </div>
  );
}

async function IntegrationsContent() {
  const ctx = await requireMember("data.view");
  const cards = await listIntegrations(ctx);
  const canTest = ctx.can("workspace.manage");
  return (
    <>
      {ctx.isDemo ? (
        <p className="mb-4 rounded-lg border border-dashed border-border-strong px-4 py-3 text-sm text-muted-foreground">
          Demo workspace: every integration runs in demo mode. Nothing here contacts a real service,
          and no simulated action is ever shown as connected or sent for real.
        </p>
      ) : null}
      <JobPoller active={cards.some((c) => c.testRunning)} label="Testing the connection" />
      <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2" aria-label="Integrations">
        {cards.map((card) => (
          <li key={card.provider} className="grid">
            <IntegrationCardView card={card} canTest={canTest} />
          </li>
        ))}
      </ul>
    </>
  );
}

function IntegrationCardView({ card, canTest }: { card: IntegrationCard; canTest: boolean }) {
  const Icon = ICONS[card.provider] ?? Workflow;
  const name = PROVIDER_LABELS[card.provider] ?? card.provider;
  const status = integrationStatus(card.state);
  const error = card.lastTestError ?? card.lastFailure?.error ?? null;
  const simulatedActivity = card.lastSuccess?.simulated ?? false;
  return (
    <Card data-integration={card.provider} data-state={card.state} className="h-full">
      <CardHeader className="flex flex-row items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-md border border-border bg-muted">
          <Icon className="size-4.5 text-muted-foreground" aria-hidden />
        </span>
        <div className="grid min-w-0 flex-1 gap-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">
              <h2>{name}</h2>
            </CardTitle>
            <Badge
              variant={status.variant}
              dot={status.variant !== "simulated" && status.variant !== "outline"}
              data-testid="integration-state"
            >
              {status.label}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">{PROVIDER_DESCRIPTIONS[card.provider]}</p>
        </div>
      </CardHeader>
      <CardContent className="grid flex-1 content-start gap-4">
        <p className="text-sm">{card.config.summary}</p>

        {card.config.missing.length ? (
          <div className="grid gap-1.5 text-sm">
            <p className="font-medium">Set on the server to connect:</p>
            <ul className="flex flex-wrap gap-1.5" aria-label="Missing settings">
              {card.config.missing.map((m) => (
                <li key={m}>
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{m}</code>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <ul className="grid gap-1 text-sm" aria-label="Used for">
          {card.config.uses.map((u) => (
            <li key={u.label} className="flex items-start gap-2">
              {u.on ? (
                <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
              ) : (
                <Minus className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              )}
              <span className={u.on ? undefined : "text-muted-foreground"}>
                {u.label}
                <span className="sr-only">{u.on ? " (on)" : " (off)"}</span>
              </span>
            </li>
          ))}
        </ul>

        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">
            {simulatedActivity ? "Last simulated run" : "Last successful sync"}
          </dt>
          <dd className="min-w-0">
            {card.lastSuccess ? (
              <ActivityLink point={card.lastSuccess} />
            ) : (
              <span className="text-muted-foreground">None yet</span>
            )}
          </dd>
          <dt className="text-muted-foreground">Last connection test</dt>
          <dd className="min-w-0">
            {card.lastTestAt ? (
              <RelativeTime iso={card.lastTestAt} />
            ) : (
              <span className="text-muted-foreground">Never</span>
            )}
          </dd>
          {card.accountLabel ? (
            <>
              <dt className="text-muted-foreground">Account</dt>
              <dd className="min-w-0 truncate">{card.accountLabel}</dd>
            </>
          ) : null}
        </dl>

        {error ? (
          <div
            role="note"
            className="flex items-start gap-2 rounded-md border border-danger/25 bg-danger-subtle px-3 py-2 text-sm text-danger-strong"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p className="min-w-0 break-words">
              {card.lastTestError ? "Last test: " : "Last run failed: "}
              {error}
              {!card.lastTestError && card.lastFailure?.href ? (
                <>
                  {" "}
                  <Link
                    href={card.lastFailure.href}
                    className="font-medium underline underline-offset-4"
                  >
                    View run
                  </Link>
                </>
              ) : null}
            </p>
          </div>
        ) : null}
      </CardContent>
      <CardFooter className="flex flex-wrap items-center gap-2">
        {canTest && card.testable ? (
          <TestConnectionButton provider={card.provider} name={name} running={card.testRunning} />
        ) : null}
        <a
          href={`${INTEGRATION_DOCS_URL}#${PROVIDER_DOCS_ANCHOR[card.provider]}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium text-primary-strong underline-offset-4 hover:underline"
        >
          <BookOpen className="size-4" aria-hidden />
          Setup guide
          <span className="sr-only">for {name} (opens in a new tab)</span>
        </a>
      </CardFooter>
    </Card>
  );
}

function ActivityLink({ point }: { point: NonNullable<IntegrationCard["lastSuccess"]> }) {
  const when = <RelativeTime iso={point.at} />;
  return point.href ? (
    <Link href={point.href} className="text-primary-strong underline-offset-4 hover:underline">
      {when}
    </Link>
  ) : (
    when
  );
}

function IntegrationsSkeleton() {
  return (
    <div
      className="grid gap-4 lg:grid-cols-2"
      role="status"
      aria-busy
      aria-label="Loading integrations"
    >
      {Array.from({ length: 5 }, (_, i) => (
        <Skeleton key={i} className="h-80 w-full" />
      ))}
    </div>
  );
}
