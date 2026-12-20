import "server-only";
import type { Ctx } from "@/lib/auth/session";
import { AppError, toAppError } from "@/lib/db/errors";
import { auditFacts, type ActivityFilter } from "@/lib/activity/filters";
import { toCsv } from "@/lib/csv";
import { WORKFLOWS } from "@/lib/workflows/catalog";

export type AuditItem = {
  kind: "audit";
  id: string;
  at: string;
  actorType: string;
  actorName: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  entityLabel: string | null;
  entityHref: string | null;
  facts: [string, string][];
};

export type RunItem = {
  kind: "run";
  id: string;
  at: string;
  workflowKey: string;
  workflowName: string;
  status: string;
  trigger: string;
  driver: string;
  simulated: boolean;
  error: string | null;
  failedStep: string | null;
  href: string;
  leadId: string | null;
  leadName: string | null;
};

export type ActivityItem = AuditItem | RunItem;

export type ActivityPage = {
  items: ActivityItem[];
  /** Cursor for older entries, or null at the end. */
  nextBefore: string | null;
  /** Audit entries are visible to admins only (RLS). */
  auditVisible: boolean;
};

const WORKFLOW_NAME = new Map(WORKFLOWS.map((w) => [w.key, `${w.code} · ${w.name}`]));

function entityHref(type: string | null, id: string | null): string | null {
  if (!id) return null;
  switch (type) {
    case "lead":
      return `/app/leads/${id}`;
    case "email_draft":
      return `/app/email?draft=${id}`;
    case "integration":
      return "/app/integrations";
    case "job":
      return "/app/workflows/error_recovery";
    default:
      return null;
  }
}

const ENTITY_NAMES: Record<string, string> = {
  email_draft: "the draft",
  integration: "Integrations",
  job: "Recovery queue",
};

function entityLabel(
  type: string | null,
  id: string | null,
  leadName: Map<string, string>,
): string | null {
  if (!type || !id) return null;
  if (type === "lead") return leadName.get(id) ?? "the lead";
  return ENTITY_NAMES[type] ?? null;
}

/**
 * The activity log: audit entries (people, the system, webhooks, n8n) and
 * recorded workflow runs, merged newest first. Audit entries are only read
 * for admins (the table's policy); others see runs.
 */
export async function listActivity(
  ctx: Ctx,
  filter: ActivityFilter,
  limit = 50,
): Promise<ActivityPage> {
  const ws = ctx.workspace.id;
  const auditVisible = ctx.can("workspace.manage");
  const since = new Date(Date.now() - filter.days * 86_400_000).toISOString();
  const wantAudit = auditVisible && filter.kind !== "runs";
  const wantRuns = filter.kind !== "audit" && !filter.actor;

  const audit = async () => {
    if (!wantAudit) return [];
    let q = ctx.supabase
      .from("audit_logs")
      .select("id, actor_id, actor_type, action, entity_type, entity_id, before, after, created_at")
      .eq("workspace_id", ws)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(limit + 1);
    if (filter.before) q = q.lt("created_at", filter.before);
    if (filter.actor) q = q.eq("actor_type", filter.actor);
    const { data, error } = await q;
    if (error) throw toAppError(error);
    return data;
  };
  const runs = async () => {
    if (!wantRuns) return [];
    let q = ctx.supabase
      .from("workflow_executions")
      .select(
        "id, workflow_key, status, trigger, driver, is_simulated, error, started_at, lead_id, execution_events(step_key, status)",
      )
      .eq("workspace_id", ws)
      .gte("started_at", since)
      .order("started_at", { ascending: false })
      .limit(limit + 1);
    if (filter.before) q = q.lt("started_at", filter.before);
    const { data, error } = await q;
    if (error) throw toAppError(error);
    return data;
  };
  const [auditRows, runRows] = await Promise.all([audit(), runs()]);

  // Names for actors and leads, in two queries.
  const actorIds = [...new Set(auditRows.map((r) => r.actor_id).filter((x): x is string => !!x))];
  const leadIds = [
    ...new Set([
      ...auditRows.filter((r) => r.entity_type === "lead" && r.entity_id).map((r) => r.entity_id!),
      ...runRows.map((r) => r.lead_id).filter((x): x is string => !!x),
    ]),
  ];
  const [profiles, leads] = await Promise.all([
    actorIds.length
      ? ctx.supabase.from("profiles").select("id, display_name").in("id", actorIds)
      : Promise.resolve({ data: [], error: null }),
    leadIds.length
      ? ctx.supabase.from("leads").select("id, full_name").eq("workspace_id", ws).in("id", leadIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (profiles.error) throw toAppError(profiles.error);
  if (leads.error) throw toAppError(leads.error);
  const actorName = new Map(profiles.data!.map((p) => [p.id, p.display_name]));
  const leadName = new Map(leads.data!.map((l) => [l.id, l.full_name]));

  const items: ActivityItem[] = [
    ...auditRows.map((r): AuditItem => ({
      kind: "audit",
      id: r.id,
      at: r.created_at,
      actorType: r.actor_type,
      actorName: r.actor_id
        ? (actorName.get(r.actor_id) ?? (r.actor_id === ctx.user.id ? "You" : null))
        : null,
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id,
      entityLabel: entityLabel(r.entity_type, r.entity_id, leadName),
      entityHref: entityHref(r.entity_type, r.entity_id),
      facts: auditFacts(r.before, r.after),
    })),
    ...runRows.map((r): RunItem => ({
      kind: "run",
      id: r.id,
      at: r.started_at,
      workflowKey: r.workflow_key,
      workflowName: WORKFLOW_NAME.get(r.workflow_key as never) ?? r.workflow_key,
      status: r.status,
      trigger: r.trigger,
      driver: r.driver,
      simulated: r.is_simulated,
      error: r.error,
      failedStep: r.execution_events.find((e) => e.status === "failed")?.step_key ?? null,
      href: `/app/workflows/${r.workflow_key}?run=${r.id}`,
      leadId: r.lead_id,
      leadName: r.lead_id ? (leadName.get(r.lead_id) ?? null) : null,
    })),
  ].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));

  const more = auditRows.length > limit || runRows.length > limit || items.length > limit;
  const page = items.slice(0, limit);
  return {
    items: page,
    nextBefore: more && page.length ? page.at(-1)!.at : null,
    auditVisible,
  };
}

/** CSV of the filtered activity (up to `max` entries), for review outside the app. */
export async function exportActivity(
  ctx: Ctx,
  filter: ActivityFilter,
  max = 2000,
): Promise<{ csv: string; rows: number }> {
  if (!ctx.can("data.export")) throw new AppError("forbidden", "Your role can't export data.");
  const rows: unknown[][] = [];
  let cursor = { ...filter, before: null as string | null };
  while (rows.length < max) {
    const page = await listActivity(ctx, cursor, 200);
    for (const i of page.items) {
      rows.push(
        i.kind === "audit"
          ? [
              i.at,
              "audit",
              i.actorName ?? i.actorType,
              i.action,
              i.entityType ?? "",
              i.entityLabel ?? i.entityId ?? "",
              i.facts.map(([k, v]) => `${k}: ${v}`).join("; "),
            ]
          : [
              i.at,
              "run",
              i.driver === "n8n" ? "n8n" : "automation",
              `${i.workflowName}: ${i.status}`,
              i.leadId ? "lead" : "",
              i.leadName ?? i.leadId ?? "",
              [
                i.simulated ? "simulated" : null,
                i.failedStep ? `failed at ${i.failedStep}` : null,
                i.error,
              ]
                .filter(Boolean)
                .join("; "),
            ],
      );
    }
    if (!page.nextBefore) break;
    cursor = { ...cursor, before: page.nextBefore };
  }
  return {
    csv: toCsv(
      ["time_utc", "type", "actor", "action", "entity_type", "entity", "details"],
      rows.slice(0, max),
    ),
    rows: Math.min(rows.length, max),
  };
}
