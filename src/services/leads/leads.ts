import "server-only";
import type { Ctx } from "@/lib/auth/session";
import { AppError, toAppError } from "@/lib/db/errors";
import { findDuplicate, type DedupeCandidate } from "@/lib/leads/dedupe";
import { emailDomain, websiteUrlFor } from "@/lib/leads/normalize";
import type { LeadInput } from "@/lib/validation/lead";
import { recordAudit } from "@/services/audit/audit";

/** Client-side table cap; beyond it the list needs server-side paging (see ARCHITECTURE §8). */
export const LEAD_LIST_LIMIT = 1000;

export type Qualification = "unscored" | "hot" | "warm" | "cold" | "needs_review";

export type LeadListRow = {
  id: string;
  fullName: string;
  email: string;
  jobTitle: string | null;
  company: string | null;
  source: string;
  qualification: Qualification;
  aiScore: number | null;
  scoreOverridden: boolean;
  scoreSimulated: boolean;
  pipelineStage: string;
  crmSyncStatus: string;
  receivedAt: string;
  lastActivityAt: string;
};

function requireWrite(ctx: Ctx) {
  if (!ctx.can("leads.write")) {
    throw new AppError("forbidden", "Your role can view leads but not change them.");
  }
}

export async function listLeads(
  ctx: Ctx,
  opts: { archived?: boolean } = {},
): Promise<LeadListRow[]> {
  let query = ctx.supabase
    .from("leads")
    .select(
      "id, full_name, email, job_title, company_name, source, qualification, ai_score, score_overridden, pipeline_stage, crm_sync_status, received_at, last_activity_at, company:companies!leads_workspace_id_company_id_fkey(name)",
    )
    .eq("workspace_id", ctx.workspace.id)
    .order("received_at", { ascending: false })
    .limit(LEAD_LIST_LIMIT);
  query = opts.archived ? query.not("archived_at", "is", null) : query.is("archived_at", null);
  const { data, error } = await query;
  if (error) throw toAppError(error);
  const rows = data ?? [];

  // Whether each lead's latest AI score came from the simulated provider.
  const simulated = new Map<string, boolean>();
  const scored = rows.filter((r) => r.ai_score !== null).map((r) => r.id);
  if (scored.length) {
    const { data: assessments, error: aErr } = await ctx.supabase
      .from("lead_assessments")
      .select("lead_id, is_simulated, created_at")
      .eq("workspace_id", ctx.workspace.id)
      .eq("kind", "ai")
      .in("lead_id", scored)
      .order("created_at", { ascending: false });
    if (aErr) throw toAppError(aErr);
    for (const a of assessments ?? []) {
      if (!simulated.has(a.lead_id)) simulated.set(a.lead_id, a.is_simulated);
    }
  }

  return rows.map((r) => ({
    id: r.id,
    fullName: r.full_name,
    email: r.email,
    jobTitle: r.job_title,
    company: r.company_name ?? r.company?.name ?? null,
    source: r.source,
    qualification: r.qualification as Qualification,
    aiScore: r.ai_score,
    scoreOverridden: r.score_overridden,
    scoreSimulated: simulated.get(r.id) ?? false,
    pipelineStage: r.pipeline_stage,
    crmSyncStatus: r.crm_sync_status,
    receivedAt: r.received_at,
    lastActivityAt: r.last_activity_at,
  }));
}

export type LeadSearchHit = { id: string; fullName: string; email: string; company: string | null };

/** Lead lookup for the command palette: name, email or company, active leads only. */
export async function searchLeads(ctx: Ctx, term: string, limit = 8): Promise<LeadSearchHit[]> {
  const q = term.trim().slice(0, 100);
  if (q.length < 2) return [];
  // Escape LIKE wildcards and PostgREST filter syntax characters.
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const quoted = `"${like.replace(/"/g, '\\"')}"`;
  const { data, error } = await ctx.supabase
    .from("leads")
    .select("id, full_name, email, company_name")
    .eq("workspace_id", ctx.workspace.id)
    .is("archived_at", null)
    .or(`full_name.ilike.${quoted},email.ilike.${quoted},company_name.ilike.${quoted}`)
    .order("last_activity_at", { ascending: false })
    .limit(limit);
  if (error) throw toAppError(error);
  return (data ?? []).map((r) => ({
    id: r.id,
    fullName: r.full_name,
    email: r.email,
    company: r.company_name,
  }));
}

/** Finds the company for a domain (or exact name), creating it when absent. */
async function resolveCompany(ctx: Ctx, input: LeadInput): Promise<string | null> {
  const ws = ctx.workspace.id;
  if (input.companyDomain) {
    const { data, error } = await ctx.supabase
      .from("companies")
      .select("id")
      .eq("workspace_id", ws)
      .eq("domain", input.companyDomain)
      .maybeSingle();
    if (error) throw toAppError(error);
    if (data) return data.id;
    const { data: created, error: cErr } = await ctx.supabase
      .from("companies")
      .insert({
        workspace_id: ws,
        name: input.companyName ?? input.companyDomain,
        domain: input.companyDomain,
        website_url: websiteUrlFor(input.companyDomain),
      })
      .select("id")
      .single();
    // Another request created it first: use that one.
    if (cErr?.code === "23505") return resolveCompany(ctx, input);
    if (cErr) throw toAppError(cErr);
    return created.id;
  }
  if (input.companyName) {
    const { data, error } = await ctx.supabase
      .from("companies")
      .select("id")
      .eq("workspace_id", ws)
      .is("domain", null)
      .ilike(
        "name",
        input.companyName.replace(/[\\%_]/g, (c) => `\\${c}`),
      )
      .limit(1)
      .maybeSingle();
    if (error) throw toAppError(error);
    if (data) return data.id;
    const { data: created, error: cErr } = await ctx.supabase
      .from("companies")
      .insert({ workspace_id: ws, name: input.companyName })
      .select("id")
      .single();
    if (cErr) throw toAppError(cErr);
    return created.id;
  }
  return null;
}

async function dedupeCandidates(
  ctx: Ctx,
  email: string,
  companyId: string | null,
  excludeId?: string,
): Promise<DedupeCandidate[]> {
  const ws = ctx.workspace.id;
  const select = "id, email, source, external_source_id, company_id";
  const [byEmail, byCompany] = await Promise.all([
    ctx.supabase
      .from("leads")
      .select(select)
      .eq("workspace_id", ws)
      .is("archived_at", null)
      .eq("email_normalized", email)
      .limit(5),
    companyId
      ? ctx.supabase
          .from("leads")
          .select(select)
          .eq("workspace_id", ws)
          .is("archived_at", null)
          .eq("company_id", companyId)
          .limit(20)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (byEmail.error) throw toAppError(byEmail.error);
  if (byCompany.error) throw toAppError(byCompany.error);
  const seen = new Set<string>();
  const out: DedupeCandidate[] = [];
  for (const r of [...(byEmail.data ?? []), ...(byCompany.data ?? [])]) {
    if (seen.has(r.id) || r.id === excludeId) continue;
    seen.add(r.id);
    out.push({
      id: r.id,
      email: r.email,
      // Same company id ⇒ same domain group; the id is the stable key here.
      companyDomain: r.company_id,
      source: r.source,
      externalSourceId: r.external_source_id,
    });
  }
  return out;
}

export type CreateLeadResult =
  | { kind: "created"; leadId: string; sameCompanyLeads: number }
  | { kind: "duplicate"; leadId: string };

export async function createLead(ctx: Ctx, input: LeadInput): Promise<CreateLeadResult> {
  requireWrite(ctx);
  const companyId = await resolveCompany(ctx, input);
  const dup = findDuplicate(
    { email: input.email, companyDomain: companyId, source: "manual" },
    await dedupeCandidates(ctx, input.email, companyId),
  );
  if (dup.kind === "duplicate") return { kind: "duplicate", leadId: dup.leadId };

  const { data, error } = await ctx.supabase
    .from("leads")
    .insert({
      workspace_id: ctx.workspace.id,
      company_id: companyId,
      full_name: input.fullName,
      email: input.email,
      job_title: input.jobTitle,
      phone: input.phone,
      company_name: input.companyName,
      source: "manual",
      message: input.message,
      budget_text: input.budget,
      urgency: input.urgency,
      owner_id: ctx.user.id,
      created_by: ctx.user.id,
    })
    .select("id")
    .single();
  if (error?.code === "23505") {
    // Lost a race with another insert of the same email.
    const again = await dedupeCandidates(ctx, input.email, null);
    if (again[0]) return { kind: "duplicate", leadId: again[0].id };
  }
  if (error) {
    const appError = toAppError(error);
    if (appError.kind === "rate_limited") {
      throw new AppError("rate_limited", "Demo workspaces are limited to 200 leads.", error);
    }
    throw appError;
  }
  await recordAudit(ctx, {
    action: "lead.create",
    entityType: "lead",
    entityId: data.id,
    after: { source: "manual", email_domain: emailDomain(input.email) },
  });
  return {
    kind: "created",
    leadId: data.id,
    sameCompanyLeads: dup.kind === "same_company" ? dup.leadIds.length : 0,
  };
}

export async function updateLead(ctx: Ctx, leadId: string, input: LeadInput): Promise<void> {
  requireWrite(ctx);
  const companyId = await resolveCompany(ctx, input);
  const dup = findDuplicate(
    { email: input.email, companyDomain: null, source: "manual" },
    await dedupeCandidates(ctx, input.email, null, leadId),
  );
  if (dup.kind === "duplicate") {
    throw new AppError("duplicate", "Another active lead already uses this email address.");
  }
  const { data, error } = await ctx.supabase
    .from("leads")
    .update({
      company_id: companyId,
      full_name: input.fullName,
      email: input.email,
      job_title: input.jobTitle,
      phone: input.phone,
      company_name: input.companyName,
      message: input.message,
      budget_text: input.budget,
      urgency: input.urgency,
      last_activity_at: new Date().toISOString(),
    })
    .eq("workspace_id", ctx.workspace.id)
    .eq("id", leadId)
    .is("archived_at", null)
    .select("id");
  if (error) throw toAppError(error);
  if (!data?.length) throw new AppError("not_found", "That lead no longer exists or is archived.");
  await recordAudit(ctx, { action: "lead.update", entityType: "lead", entityId: leadId });
}

/** Archives (or restores) leads; returns how many changed. */
export async function setLeadsArchived(
  ctx: Ctx,
  leadIds: string[],
  archived: boolean,
): Promise<number> {
  requireWrite(ctx);
  if (leadIds.length === 0) return 0;
  if (leadIds.length > 500)
    throw new AppError("invalid_input", "Select at most 500 leads at a time.");
  let query = ctx.supabase
    .from("leads")
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq("workspace_id", ctx.workspace.id)
    .in("id", leadIds);
  query = archived ? query.is("archived_at", null) : query.not("archived_at", "is", null);
  const { data, error } = await query.select("id");
  if (error) {
    // Restoring a lead whose email is now used by another active lead.
    if (error.code === "23505") {
      throw new AppError("duplicate", "A lead with the same email is already active.", error);
    }
    throw toAppError(error);
  }
  const ids = (data ?? []).map((r) => r.id);
  for (const id of ids) {
    await recordAudit(ctx, {
      action: archived ? "lead.archive" : "lead.restore",
      entityType: "lead",
      entityId: id,
    });
  }
  return ids.length;
}

export async function addLeadNote(ctx: Ctx, leadId: string, body: string): Promise<void> {
  requireWrite(ctx);
  const { error } = await ctx.supabase.from("lead_notes").insert({
    workspace_id: ctx.workspace.id,
    lead_id: leadId,
    author_id: ctx.user.id,
    body,
  });
  if (error) throw toAppError(error);
}
