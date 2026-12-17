import { CLOSED_STAGES, PIPELINE_STAGES, type PipelineStage } from "./stages";

export type BoardLead = {
  id: string;
  name: string;
  company: string | null;
  qualification: string;
  score: number | null;
  stage: PipelineStage;
  receivedAt: string;
  /** When the lead entered its current stage (last move, else when it arrived). */
  stageSince: string;
};

export type StageEvent = { leadId: string; toStage: string; createdAt: string };

/** Last time each lead entered the stage it is in now. */
export function stageSince(
  leads: readonly { id: string; stage: string; receivedAt: string }[],
  events: readonly StageEvent[],
): Map<string, string> {
  const latest = new Map<string, string>();
  const current = new Map(leads.map((l) => [l.id, l.stage]));
  for (const e of events) {
    if (current.get(e.leadId) !== e.toStage) continue;
    const seen = latest.get(e.leadId);
    if (!seen || e.createdAt > seen) latest.set(e.leadId, e.createdAt);
  }
  return new Map(leads.map((l) => [l.id, latest.get(l.id) ?? l.receivedAt]));
}

/**
 * Cards per column: hottest first (score, then most recently moved), so the
 * leads worth acting on are on top.
 */
export function groupByStage(leads: readonly BoardLead[]): Record<PipelineStage, BoardLead[]> {
  const columns = Object.fromEntries(PIPELINE_STAGES.map((s) => [s, [] as BoardLead[]])) as Record<
    PipelineStage,
    BoardLead[]
  >;
  for (const lead of leads) columns[lead.stage].push(lead);
  for (const stage of PIPELINE_STAGES) {
    columns[stage].sort(
      (a, b) => (b.score ?? -1) - (a.score ?? -1) || b.stageSince.localeCompare(a.stageSince),
    );
  }
  return columns;
}

/** Applies a move to the board (used for optimistic updates). */
export function applyMove(
  leads: readonly BoardLead[],
  move: { leadId: string; to: PipelineStage; at: string },
): BoardLead[] {
  return leads.map((l) =>
    l.id === move.leadId && l.stage !== move.to ? { ...l, stage: move.to, stageSince: move.at } : l,
  );
}

export type PipelineStats = {
  open: number;
  won: number;
  lost: number;
  /** Won ÷ closed; null until something has closed. */
  winRate: number | null;
  /** Median days from arrival to Won; null without wins. */
  medianDaysToWin: number | null;
  /** Stage changes in the last 7 days. */
  movesLast7Days: number;
};

const DAY_MS = 86_400_000;

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

export function pipelineStats(
  leads: readonly BoardLead[],
  events: readonly StageEvent[],
  now: Date,
): PipelineStats {
  const count = (stage: PipelineStage) => leads.filter((l) => l.stage === stage).length;
  const won = count("won");
  const lost = count("lost");
  const wonLeads = new Map(leads.filter((l) => l.stage === "won").map((l) => [l.id, l]));
  const wonAt = stageSince(
    [...wonLeads.values()],
    events.filter((e) => e.toStage === "won"),
  );
  const days = [...wonLeads.values()].flatMap((l) => {
    const at = wonAt.get(l.id);
    return at && at !== l.receivedAt
      ? [Math.max(0, (Date.parse(at) - Date.parse(l.receivedAt)) / DAY_MS)]
      : [];
  });
  const since = now.getTime() - 7 * DAY_MS;
  const daysToWin = median(days);
  return {
    open: leads.filter((l) => !CLOSED_STAGES.includes(l.stage)).length,
    won,
    lost,
    winRate: won + lost ? won / (won + lost) : null,
    medianDaysToWin: daysToWin === null ? null : Math.round(daysToWin * 10) / 10,
    movesLast7Days: events.filter((e) => Date.parse(e.createdAt) >= since).length,
  };
}

/** "Today", "1 day", "12 days", "3 mo" — how long a card has sat in its column. */
export function timeInStage(since: string, now: Date): string {
  const days = Math.floor((now.getTime() - Date.parse(since)) / DAY_MS);
  if (days < 1) return "Today";
  if (days < 60) return `${days} day${days === 1 ? "" : "s"}`;
  return `${Math.floor(days / 30)} mo`;
}
