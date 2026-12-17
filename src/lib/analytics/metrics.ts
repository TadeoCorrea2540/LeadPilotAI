import { bucketLabel, bucketStart, bucketStarts, dateInZone, type Period } from "./period";

/**
 * Dashboard numbers as pure functions over stored rows, so each one can be
 * traced to a query and tested with fixtures. Periods are [from, to).
 */

export type LeadRow = {
  id: string;
  receivedAt: string;
  source: string;
  qualification: string;
  aiScore: number | null;
  stage: string;
};
export type StageEventRow = { leadId: string; toStage: string };
export type AppointmentRow = { createdAt: string; status: string };
export type ExecutionRow = { startedAt: string; status: string };

/** Fewest observations in the comparison period before a change is shown. */
export const MIN_COMPARISON_BASIS = 5;
export const QUALIFIED = ["hot", "warm"] as const;
/** Proposed or failed meetings are not booked; cancelled ones no longer are. */
export const BOOKED_STATUSES = ["confirmed", "rescheduled"] as const;
const isQualified = (q: string) => (QUALIFIED as readonly string[]).includes(q);

export const within = (iso: string, from: Date, to: Date) => {
  const t = Date.parse(iso);
  return t >= from.getTime() && t < to.getTime();
};

export type Delta = {
  /** Percent change for counts, point change for averages. */
  kind: "percent" | "points";
  value: number;
  direction: "up" | "down" | "flat";
  tone: "good" | "bad" | "neutral";
};

export type Comparison = { kind: "delta"; delta: Delta } | { kind: "unavailable"; reason: string };

export type Kpi = {
  key: "leads" | "qualified" | "avg_score" | "meetings" | "workflows" | "approvals";
  label: string;
  value: number | null;
  /** Display unit for value: count or score points. */
  unit: "count" | "score";
  comparison: Comparison | null;
  hint: string;
};

type Higher = "good" | "neutral";

function compare(
  current: number,
  previous: number,
  kind: Delta["kind"],
  higher: Higher,
): Delta | null {
  if (kind === "percent" && previous === 0) return null;
  const raw = kind === "percent" ? ((current - previous) / previous) * 100 : current - previous;
  const value = Math.round(raw * 10) / 10;
  const direction = value > 0 ? "up" : value < 0 ? "down" : "flat";
  const tone =
    higher === "neutral" || direction === "flat" ? "neutral" : direction === "up" ? "good" : "bad";
  return { kind, value, direction, tone };
}

const average = (xs: number[]) =>
  xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null;

export type KpiInput = {
  period: Period;
  /** Leads received in [prevFrom, to). */
  leads: readonly LeadRow[];
  /** Appointments created in [prevFrom, to). */
  appointments: readonly AppointmentRow[];
  /** Executions started in [prevFrom, to). */
  executions: readonly ExecutionRow[];
  pendingApprovals: number;
  /** Earliest stored lead; comparisons need data covering the whole previous period. */
  dataSince: string | null;
};

export function kpis(input: KpiInput): Kpi[] {
  const { period } = input;
  const cur = <T>(rows: readonly T[], at: (r: T) => string) =>
    rows.filter((r) => within(at(r), period.from, period.to));
  const prev = <T>(rows: readonly T[], at: (r: T) => string) =>
    rows.filter((r) => within(at(r), period.prevFrom, period.prevTo));

  const covered =
    input.dataSince !== null && Date.parse(input.dataSince) <= period.prevFrom.getTime();
  const noHistory: Comparison = {
    kind: "unavailable",
    reason: input.dataSince ? "Not enough history to compare" : "No data to compare yet",
  };
  const comparison = (
    current: number | null,
    previous: number | null,
    basis: number,
    kind: Delta["kind"],
    higher: Higher,
  ): Comparison => {
    if (!covered) return noHistory;
    if (current === null || previous === null || basis < MIN_COMPARISON_BASIS) {
      return { kind: "unavailable", reason: "Too little data to compare" };
    }
    const delta = compare(current, previous, kind, higher);
    return delta ? { kind: "delta", delta } : { kind: "unavailable", reason: "None last period" };
  };

  const leadsNow = cur(input.leads, (l) => l.receivedAt);
  const leadsPrev = prev(input.leads, (l) => l.receivedAt);
  const qualifiedNow = leadsNow.filter((l) => isQualified(l.qualification)).length;
  const qualifiedPrev = leadsPrev.filter((l) => isQualified(l.qualification)).length;
  const scoresNow = leadsNow.flatMap((l) => (l.aiScore === null ? [] : [l.aiScore]));
  const scoresPrev = leadsPrev.flatMap((l) => (l.aiScore === null ? [] : [l.aiScore]));
  const booked = (rows: readonly AppointmentRow[]) =>
    rows.filter((a) => (BOOKED_STATUSES as readonly string[]).includes(a.status));
  const meetingsNow = booked(cur(input.appointments, (a) => a.createdAt)).length;
  const meetingsPrev = booked(prev(input.appointments, (a) => a.createdAt)).length;
  const runsNow = cur(input.executions, (e) => e.startedAt);
  const runsPrev = prev(input.executions, (e) => e.startedAt);
  const finished = runsNow.filter((e) => e.status !== "running");
  const succeeded = finished.filter((e) => e.status === "succeeded").length;

  const share = (part: number, whole: number) =>
    whole ? `${Math.round((part / whole) * 100)}% of leads received` : "No leads in this period";

  return [
    {
      key: "leads",
      label: "Total leads",
      value: leadsNow.length,
      unit: "count",
      comparison: comparison(
        leadsNow.length,
        leadsPrev.length,
        leadsPrev.length,
        "percent",
        "good",
      ),
      hint: "Received in this period",
    },
    {
      key: "qualified",
      label: "Qualified leads",
      value: qualifiedNow,
      unit: "count",
      comparison: comparison(qualifiedNow, qualifiedPrev, leadsPrev.length, "percent", "good"),
      hint: share(qualifiedNow, leadsNow.length),
    },
    {
      key: "avg_score",
      label: "Average lead score",
      value: average(scoresNow),
      unit: "score",
      // An average of a handful of leads swings wildly: both periods need a sample.
      comparison: comparison(
        average(scoresNow),
        average(scoresPrev),
        Math.min(scoresNow.length, scoresPrev.length),
        "points",
        "good",
      ),
      hint: scoresNow.length
        ? `${scoresNow.length} scored lead${scoresNow.length === 1 ? "" : "s"}`
        : "No scored leads",
    },
    {
      key: "meetings",
      label: "Meetings booked",
      value: meetingsNow,
      unit: "count",
      comparison: comparison(meetingsNow, meetingsPrev, meetingsPrev, "percent", "good"),
      hint: "Booked in this period",
    },
    {
      key: "workflows",
      label: "Workflows executed",
      value: runsNow.length,
      unit: "count",
      comparison: comparison(
        runsNow.length,
        runsPrev.length,
        runsPrev.length,
        "percent",
        "neutral",
      ),
      hint: finished.length
        ? `${Math.round((succeeded / finished.length) * 100)}% succeeded`
        : "No finished runs",
    },
    {
      key: "approvals",
      label: "Pending email approvals",
      value: input.pendingApprovals,
      unit: "count",
      comparison: null,
      hint: "Waiting now, any date",
    },
  ];
}

export type AcquisitionPoint = { start: string; label: string; leads: number; qualified: number };

/** Leads received per day, week or month of the period (workspace time zone). */
export function acquisition(leads: readonly LeadRow[], period: Period): AcquisitionPoint[] {
  const points = new Map(
    bucketStarts(period).map((start) => [
      start,
      { start, label: bucketLabel(start, period.bucket), leads: 0, qualified: 0 },
    ]),
  );
  for (const lead of leads) {
    if (!within(lead.receivedAt, period.from, period.to)) continue;
    const day = dateInZone(new Date(lead.receivedAt), period.timeZone);
    const point = points.get(bucketStart(day, period.bucket));
    if (!point) continue;
    point.leads++;
    if (isQualified(lead.qualification)) point.qualified++;
  }
  return [...points.values()];
}

export type SplitPart = {
  key: "qualified" | "not_qualified" | "needs_review" | "unscored";
  label: string;
  count: number;
  share: number;
  detail: string | null;
};

/** Qualified (Hot + Warm) vs not, with the leads still waiting on a decision. */
export function qualificationSplit(leads: readonly LeadRow[]): {
  total: number;
  parts: SplitPart[];
} {
  const count = (q: string) => leads.filter((l) => l.qualification === q).length;
  const hot = count("hot");
  const warm = count("warm");
  const total = leads.length;
  const part = (key: SplitPart["key"], label: string, n: number, detail: string | null = null) => ({
    key,
    label,
    count: n,
    share: total ? n / total : 0,
    detail,
  });
  return {
    total,
    parts: [
      part("qualified", "Qualified", hot + warm, `${hot} hot · ${warm} warm`),
      part("not_qualified", "Not qualified", count("cold"), "Cold, score below 60"),
      part("needs_review", "Needs review", count("needs_review"), "Waiting for a person"),
      part("unscored", "Not scored yet", count("unscored")),
    ],
  };
}

export type SourceRow = { source: string; count: number; share: number };

/** Lead sources, largest first. */
export function sources(leads: readonly LeadRow[]): SourceRow[] {
  const counts = new Map<string, number>();
  for (const l of leads) counts.set(l.source, (counts.get(l.source) ?? 0) + 1);
  return [...counts.entries()]
    .map(([source, count]) => ({ source, count, share: leads.length ? count / leads.length : 0 }))
    .sort((a, b) => b.count - a.count || a.source.localeCompare(b.source));
}

/** Pipeline order; `lost` can follow any stage and is not a step. */
export const STAGE_PATH = [
  "new",
  "researching",
  "qualified",
  "contacted",
  "meeting_scheduled",
  "won",
] as const;
const FUNNEL_STEPS = ["new", "qualified", "contacted", "meeting_scheduled", "won"] as const;
export const FUNNEL_LABELS: Record<(typeof FUNNEL_STEPS)[number], string> = {
  new: "Received",
  qualified: "Qualified",
  contacted: "Contacted",
  meeting_scheduled: "Meeting scheduled",
  won: "Won",
};

export type FunnelStep = {
  stage: (typeof FUNNEL_STEPS)[number];
  label: string;
  count: number;
  /** Share of the previous step that got here; null for the first. */
  fromPrevious: number | null;
  ofTotal: number;
};

/**
 * How far each lead got: the furthest stage in its history or its current stage,
 * so a lost lead still counts for the stages it reached.
 */
export function funnel(leads: readonly LeadRow[], events: readonly StageEventRow[]): FunnelStep[] {
  const rank = (stage: string) => (STAGE_PATH as readonly string[]).indexOf(stage);
  const furthest = new Map(leads.map((l) => [l.id, Math.max(0, rank(l.stage))]));
  for (const e of events) {
    const current = furthest.get(e.leadId);
    if (current !== undefined) furthest.set(e.leadId, Math.max(current, rank(e.toStage)));
  }
  const reached = [...furthest.values()];
  let previous: number | null = null;
  return FUNNEL_STEPS.map((stage) => {
    const count = reached.filter((r) => r >= rank(stage)).length;
    const step = {
      stage,
      label: FUNNEL_LABELS[stage],
      count,
      fromPrevious: previous === null ? null : previous ? count / previous : 0,
      ofTotal: leads.length ? count / leads.length : 0,
    };
    previous = count;
    return step;
  });
}

export type ScoreBin = { from: number; to: number; label: string; count: number };

/** Scored leads in bins of 10 (the last bin is 90–100). */
export function scoreDistribution(leads: readonly LeadRow[]): ScoreBin[] {
  const bins: ScoreBin[] = Array.from({ length: 10 }, (_, i) => ({
    from: i * 10,
    to: i === 9 ? 100 : i * 10 + 9,
    label: i === 9 ? "90–100" : `${i * 10}–${i * 10 + 9}`,
    count: 0,
  }));
  for (const l of leads) {
    if (l.aiScore === null) continue;
    bins[Math.min(9, Math.max(0, Math.floor(l.aiScore / 10)))]!.count++;
  }
  return bins;
}

/** Round y-axis ticks from 0 (steps of 1, 2 or 5 × 10ⁿ, about four of them). */
export function axisTicks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(
    1,
    [1, 2, 5, 10].map((m) => m * magnitude).find((s) => s >= rough)!,
  );
  const top = Math.ceil(max / step) * step;
  return Array.from({ length: top / step + 1 }, (_, i) => i * step);
}
