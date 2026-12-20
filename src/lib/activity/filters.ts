/** Activity log filters, parsed from the URL (anything unknown falls back to the default). */
export const ACTIVITY_KINDS = ["all", "audit", "runs"] as const;
export const ACTIVITY_PERIODS = [7, 30, 90] as const;
export const ACTOR_TYPES = ["user", "system", "webhook", "n8n"] as const;

export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
export type ActorType = (typeof ACTOR_TYPES)[number];

export type ActivityFilter = {
  kind: ActivityKind;
  days: (typeof ACTIVITY_PERIODS)[number];
  actor: ActorType | null;
  /** Cursor: only entries strictly older than this instant. */
  before: string | null;
};

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function parseActivityFilter(
  params: Record<string, string | string[] | undefined>,
): ActivityFilter {
  const kind = first(params.kind);
  const days = Number(first(params.days));
  const actor = first(params.actor);
  const before = first(params.before);
  return {
    kind: (ACTIVITY_KINDS as readonly string[]).includes(kind ?? "")
      ? (kind as ActivityKind)
      : "all",
    days: (ACTIVITY_PERIODS as readonly number[]).includes(days)
      ? (days as ActivityFilter["days"])
      : 30,
    actor: (ACTOR_TYPES as readonly string[]).includes(actor ?? "") ? (actor as ActorType) : null,
    before: before && !Number.isNaN(Date.parse(before)) ? new Date(before).toISOString() : null,
  };
}

/** Query string for a filter (defaults left out). */
export function activityQuery(f: Partial<ActivityFilter>): string {
  const q = new URLSearchParams();
  if (f.kind && f.kind !== "all") q.set("kind", f.kind);
  if (f.days && f.days !== 30) q.set("days", String(f.days));
  if (f.actor) q.set("actor", f.actor);
  if (f.before) q.set("before", f.before);
  const s = q.toString();
  return s ? `?${s}` : "";
}

const SENSITIVE_KEY = /token|secret|password|key|hash|signature|ip/i;

/**
 * A few readable facts from an audit row's before/after JSON: scalar values
 * only, short, and never keys that look like credentials.
 */
export function auditFacts(before: unknown, after: unknown, max = 4): [string, string][] {
  const facts: [string, string][] = [];
  const add = (obj: unknown, prefix: string) => {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return;
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (facts.length >= max) return;
      if (SENSITIVE_KEY.test(k)) continue;
      if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean") continue;
      const text = String(v);
      if (!text || text.length > 80) continue;
      facts.push([`${prefix}${k.replaceAll("_", " ")}`, text]);
    }
  };
  add(after, "");
  add(before, "was ");
  return facts;
}
