import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { StatTile } from "@/components/stat-tile";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { AgentChat } from "@/features/agent/agent-chat";
import { AGENT_STATUS } from "@/features/agent/labels";
import {
  ResearchPanel,
  ReviewPanel,
  RunsPanel,
  TasksPanel,
  ToolLogPanel,
  ToolsPanel,
  UsagePanel,
} from "@/features/agent/panels";
import { requireMember } from "@/lib/auth/session";
import { getTranscript } from "@/services/agent/conversations";
import { getAgentOverview } from "@/services/agent/overview";

export const metadata: Metadata = { title: "AI Agent" };

type Props = { searchParams: Promise<{ c?: string | string[] }> };

const MODE_NOTE: Record<string, string> = {
  demo: "Demo workspaces always use the simulated agent.",
  fixture: "No AI provider is configured (AI_PROVIDER=fixture).",
  missing_key: "AI_PROVIDER is anthropic but no API key is set.",
  not_implemented: "The configured AI provider is not available yet.",
};

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export default function AgentPage({ searchParams }: Props) {
  return (
    <Suspense fallback={<AgentSkeleton />}>
      <Agent searchParams={searchParams} />
    </Suspense>
  );
}

async function Agent({ searchParams }: Props) {
  const ctx = await requireMember("data.view");
  const c = (await searchParams).c;
  const conversationId = typeof c === "string" ? c : null;
  const [overview, transcript] = await Promise.all([
    getAgentOverview(ctx),
    conversationId ? getTranscript(ctx, conversationId) : Promise.resolve(null),
  ]);
  const { mode, processed, tasks, usage } = overview;
  const status = AGENT_STATUS[overview.status]!;
  const suggestions = [
    "Which leads should I prioritize today?",
    "Show me leads with high scores that have not been contacted.",
    overview.coldLead
      ? `Why was ${overview.coldLead} classified as cold?`
      : "Why was this lead classified as cold?",
    "Summarize the most promising opportunities.",
  ];

  return (
    <div>
      <PageHeader
        title="AI Agent"
        description="Ask about your leads and pipeline, and see what the AI did and what waits for you."
        actions={
          mode.simulated ? (
            <Badge variant="simulated" title={MODE_NOTE[mode.reason]}>
              Simulated agent
            </Badge>
          ) : (
            <Badge variant="ai" dot>
              Live · <span className="font-mono">{mode.model}</span>
            </Badge>
          )
        }
      />

      <dl className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Agent status"
          value={
            <Badge variant={status.variant} dot className="h-6 text-sm">
              {status.label}
            </Badge>
          }
          hint={
            mode.simulated ? (MODE_NOTE[mode.reason] ?? status.description) : status.description
          }
        />
        <StatTile
          label="Leads processed"
          value={processed.assessedLeads.toLocaleString("en-US")}
          hint={`of ${processed.openLeads.toLocaleString("en-US")} open leads · ${processed.assessments30d.toLocaleString("en-US")} assessments in 30 days`}
        />
        <StatTile
          label="Current tasks"
          value={(tasks.running + tasks.queued).toLocaleString("en-US")}
          hint={`${tasks.running} running · ${tasks.queued} queued`}
        />
        <StatTile
          label={`AI calls, last ${usage.windowDays} days`}
          value={usage.totalCalls.toLocaleString("en-US")}
          hint={
            usage.allSimulated || usage.totalCalls === 0
              ? "All simulated · $0.00"
              : `${usd.format(usage.totalCostUsd)} est.`
          }
        />
      </dl>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <AgentChat
          initial={transcript}
          conversations={overview.conversations}
          canChat={overview.canChat}
          simulated={mode.simulated}
          suggestions={suggestions}
        />
        <div className="grid content-start gap-4">
          <ReviewPanel review={overview.review} />
          <TasksPanel tasks={tasks} />
          <ToolsPanel tools={overview.tools} cannot={overview.cannot} />
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <RunsPanel runs={overview.runs} />
        <ResearchPanel research={overview.research} />
        <UsagePanel usage={usage} />
        <ToolLogPanel calls={overview.toolCalls} isAdmin={ctx.can("workspace.manage")} />
      </div>
    </div>
  );
}

function AgentSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading the agent">
      <div className="mb-6 grid gap-2">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Skeleton className="h-[32rem]" />
        <div className="grid content-start gap-4">
          <Skeleton className="h-40" />
          <Skeleton className="h-32" />
          <Skeleton className="h-48" />
        </div>
      </div>
    </div>
  );
}
