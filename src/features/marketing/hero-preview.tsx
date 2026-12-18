import { Columns3, LayoutDashboard, Mail, Users, Workflow } from "lucide-react";
import { LogoMark } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import { QualificationBadge } from "@/features/leads/qualification-badge";
import { STAGE_LABELS } from "@/features/leads/labels";
import { SAMPLE_ASSESSMENT, SAMPLE_KPIS, SAMPLE_LEADS } from "@/lib/marketing/sample";
import { SCORE_CATEGORIES, computeTotal, labelFor } from "@/lib/scoring";
import { cn } from "@/lib/utils";

const SIDEBAR = [
  { label: "Overview", icon: LayoutDashboard, active: true },
  { label: "Leads", icon: Users },
  { label: "Pipeline", icon: Columns3 },
  { label: "Emails", icon: Mail },
  { label: "Workflows", icon: Workflow },
] as const;

/**
 * The hero's product picture, drawn with the app's own badges and scoring code
 * over fictional data. It is `inert`: nothing in it looks clickable to the
 * keyboard, and the caption says what it is.
 */
export function HeroPreview() {
  const lead = SAMPLE_LEADS[0]!;
  const total = computeTotal(SAMPLE_ASSESSMENT.categories);
  return (
    <figure aria-labelledby="hero-preview-caption" className="relative" data-hero-preview>
      <div
        inert
        className="overflow-hidden rounded-xl border border-border bg-background text-left shadow-2xl shadow-foreground/5 select-none"
      >
        <div className="flex h-10 items-center gap-2 border-b border-border bg-card px-3">
          <LogoMark className="size-5" />
          <span className="text-xs font-medium">Demo workspace</span>
          <span className="text-xs text-muted-foreground">/ Overview</span>
          <Badge variant="simulated" className="ml-auto">
            Sample data
          </Badge>
        </div>
        <div className="flex">
          <div className="hidden w-40 shrink-0 border-r border-border bg-sidebar p-2 lg:block">
            <ul className="grid gap-0.5">
              {SIDEBAR.map(({ label, icon: Icon, ...rest }) => (
                <li
                  key={label}
                  className={cn(
                    "flex items-center gap-2 rounded-md px-2 py-1.5 text-xs",
                    "active" in rest
                      ? "bg-sidebar-accent font-medium text-foreground"
                      : "text-muted-foreground",
                  )}
                >
                  <Icon className="size-3.5" aria-hidden />
                  {label}
                </li>
              ))}
            </ul>
          </div>
          <div className="grid min-w-0 flex-1 gap-3 p-3 sm:p-4">
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {SAMPLE_KPIS.map((k) => (
                <div key={k.label} className="rounded-lg border border-border bg-card p-2.5">
                  <dt className="text-[11px] font-medium text-muted-foreground">{k.label}</dt>
                  <dd className="mt-0.5 text-lg font-semibold tracking-tight tabular-nums">
                    {k.value}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_15rem]">
              <div className="rounded-lg border border-border bg-card">
                <p className="border-b border-border px-3 py-2 text-xs font-medium">Recent leads</p>
                <ul className="divide-y divide-border">
                  {SAMPLE_LEADS.map((l) => (
                    <li key={l.name} className="flex items-center gap-3 px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium">{l.name}</p>
                        <p className="truncate text-[11px] text-muted-foreground">{l.company}</p>
                      </div>
                      <span className="hidden text-[11px] text-muted-foreground sm:inline md:hidden lg:inline">
                        {STAGE_LABELS[l.stage]}
                      </span>
                      <QualificationBadge value={l.label} />
                      <span className="w-6 text-right text-xs font-medium tabular-nums">
                        {l.score}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="hidden rounded-lg border border-border bg-card p-3 md:block">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium">{lead.name}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{lead.company}</p>
                  </div>
                  <Badge variant="ai">AI score</Badge>
                </div>
                <p className="mt-3 flex items-baseline gap-2">
                  <span className="text-3xl font-semibold tracking-tight tabular-nums">
                    {total}
                  </span>
                  <span className="text-xs text-muted-foreground">/ 100</span>
                  <span className="ml-auto">
                    <QualificationBadge value={labelFor(total)} />
                  </span>
                </p>
                <ul className="mt-3 grid gap-2">
                  {SCORE_CATEGORIES.map(({ key, label, max }) => {
                    const score = SAMPLE_ASSESSMENT.categories[key].score;
                    return (
                      <li key={key} className="grid gap-1">
                        <div className="flex justify-between text-[11px]">
                          <span className="text-muted-foreground">{label}</span>
                          <span className="font-medium tabular-nums">
                            {score}/{max}
                          </span>
                        </div>
                        <div className="h-1 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${(score / max) * 100}%` }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </div>
      <figcaption
        id="hero-preview-caption"
        className="mt-3 text-center text-xs text-muted-foreground"
      >
        Product preview drawn with the app&apos;s own components. People, companies and numbers are
        fictional.
      </figcaption>
    </figure>
  );
}
