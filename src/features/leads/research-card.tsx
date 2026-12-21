import { Loader2, ShieldAlert, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatTimeAgo } from "@/lib/format/time";
import type { ResearchFindings, SkippedPage } from "@/lib/research/types";
import { RefreshResearchButton } from "./qualify-button";

export type ResearchCardData = {
  leadId: string;
  company: { domain: string | null } | null;
  sources: {
    id: string;
    url: string;
    title: string | null;
    excerpt: string | null;
    retrievedAt: string;
    isSimulated: boolean;
    researchId: string | null;
  }[];
  run: {
    id: string;
    status: "completed" | "failed";
    findings: ResearchFindings | null;
    skipped: SkippedPage[];
    pagesUsed: number;
    error: string | null;
    model: string | null;
    isSimulated: boolean;
    createdAt: string;
  } | null;
  /** A qualification job (which researches first) is queued or running. */
  running: boolean;
  /** The viewer may start research (AI run permission, lead not archived). */
  canRefresh: boolean;
};

const dateTime = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });

function Time({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} title={dateTime.format(new Date(iso))} className="tabular-nums">
      {formatTimeAgo(iso)}
    </time>
  );
}

/** Short label for a cited page: its path on the company's site. */
function pageLabel(url: string) {
  try {
    const { pathname } = new URL(url);
    return pathname === "/" ? "home page" : pathname;
  } catch {
    return "source";
  }
}

/** Links to the company's own pages: never followed with our referrer or as an endorsement. */
function SourceLink({ url, children }: { url: string; children?: React.ReactNode }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="underline-offset-4 hover:underline"
    >
      {children ?? pageLabel(url)}
    </a>
  );
}

function Cite({ url }: { url: string }) {
  return (
    <span className="text-xs text-muted-foreground">
      {" "}
      (<SourceLink url={url} />)
    </span>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[6rem_1fr] gap-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function Findings({ findings }: { findings: ResearchFindings }) {
  const notStated = <span className="text-muted-foreground">Not stated</span>;
  // Industry and location have their own rows.
  const unknowns = findings.unknowns.filter((u) => !/^(industry|location)$/i.test(u.trim()));
  return (
    <div className="grid gap-3">
      {findings.summary ? (
        <p className="text-sm">
          {findings.summary}
          {findings.summarySources[0] ? <Cite url={findings.summarySources[0]} /> : null}
        </p>
      ) : null}
      <dl className="grid gap-2">
        <Row label="Industry">
          {findings.industry ? (
            <>
              {findings.industry.value}
              <Cite url={findings.industry.sourceUrl} />
            </>
          ) : (
            notStated
          )}
        </Row>
        <Row label="Location">
          {findings.location ? (
            <>
              {findings.location.value}
              <Cite url={findings.location.sourceUrl} />
            </>
          ) : (
            notStated
          )}
        </Row>
        {findings.products.length ? (
          <Row label="Offers">
            <ul className="grid gap-0.5">
              {findings.products.map((p, i) => (
                <li key={i}>
                  {p.value}
                  <Cite url={p.sourceUrl} />
                </li>
              ))}
            </ul>
          </Row>
        ) : null}
        {findings.signals.length ? (
          <Row label="Signals">
            <ul className="grid gap-0.5">
              {findings.signals.map((s, i) => (
                <li key={i}>
                  {s.fact}
                  <Cite url={s.sourceUrl} />
                </li>
              ))}
            </ul>
          </Row>
        ) : null}
      </dl>
      {unknowns.length ? (
        <p className="text-xs text-muted-foreground">
          Not found on the pages read: {unknowns.join(", ")}.
        </p>
      ) : null}
    </div>
  );
}

export function ResearchCard({ data }: { data: ResearchCardData }) {
  const { run, running } = data;
  const runSources = run ? data.sources.filter((s) => s.researchId === run.id) : [];
  const sources = runSources.length ? runSources : data.sources;
  const flagged = run?.findings?.flaggedSources ?? [];
  const hasDomain = !!data.company?.domain;
  const refresh =
    data.canRefresh && hasDomain ? (
      <RefreshResearchButton
        leadId={data.leadId}
        running={running}
        label={run ? "Refresh" : "Research"}
      />
    ) : null;

  return (
    <Card data-research={run?.status ?? "none"}>
      <CardHeader>
        <CardTitle>
          <h2>Company research</h2>
        </CardTitle>
        <CardDescription>
          From the company&apos;s public pages. Page text is untrusted data for the AI.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {running ? (
          <p className="flex items-center gap-2 text-sm" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            Researching and qualifying…
          </p>
        ) : null}

        {run ? (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            {run.status === "failed" ? (
              <Badge variant="danger" dot>
                Research failed
              </Badge>
            ) : (
              <Badge variant="success" dot>
                Researched
              </Badge>
            )}
            {run.isSimulated ? <Badge variant="simulated">Simulated</Badge> : null}
            <span>
              <Time iso={run.createdAt} />
              {run.model ? ` · ${run.model}` : ""}
            </span>
            {refresh ? <span className="ml-auto">{refresh}</span> : null}
          </div>
        ) : null}

        {flagged.length ? (
          <div
            className="flex gap-2 rounded-md border border-warning/30 bg-warning-subtle p-3 text-sm text-warning-strong"
            data-flagged-sources={flagged.length}
          >
            <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p>
              {flagged.length === 1 ? "A page" : `${flagged.length} pages`} contained text addressed
              to AI systems (
              {flagged.map((u, i) => (
                <span key={u}>
                  {i ? ", " : ""}
                  <SourceLink url={u} />
                </span>
              ))}
              ). It was treated as data and ignored: it cannot change the score, approve or send
              anything.
            </p>
          </div>
        ) : null}

        {run?.status === "failed" ? (
          <p className="flex gap-2 text-sm text-danger-strong">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {run.error ?? "Research failed."} Qualification used what was already known.
          </p>
        ) : null}

        {run?.status === "completed" && run.findings ? <Findings findings={run.findings} /> : null}

        {!run && !running ? (
          <div className="grid justify-items-start gap-3">
            <p className="text-sm text-muted-foreground">
              {hasDomain
                ? "Not researched yet. Research runs when the lead is qualified."
                : "Add the company's website to research it."}
            </p>
            {refresh}
          </div>
        ) : null}

        {sources.length ? (
          <div className="grid gap-2">
            <h3 className="text-xs font-medium text-muted-foreground">
              Sources ({sources.length})
            </h3>
            <ul className="grid gap-2">
              {sources.map((r) => (
                <li key={r.id} className="grid gap-0.5 text-sm">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate font-medium">
                      <SourceLink url={r.url}>{r.title ?? r.url}</SourceLink>
                    </span>
                    {r.isSimulated ? <Badge variant="simulated">Simulated</Badge> : null}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">{r.url}</p>
                  <p className="text-xs text-muted-foreground">
                    Retrieved <Time iso={r.retrievedAt} />
                  </p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {run?.skipped.length ? (
          <details className="text-sm">
            <summary className="cursor-pointer text-xs text-muted-foreground">
              {run.skipped.length} page{run.skipped.length === 1 ? "" : "s"} not read
            </summary>
            <ul className="mt-2 grid gap-1 text-xs">
              {run.skipped.map((s) => (
                <li key={s.url} className="grid">
                  <span className="truncate">{s.url}</span>
                  <span className="text-muted-foreground">{s.reason}</span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </CardContent>
    </Card>
  );
}
