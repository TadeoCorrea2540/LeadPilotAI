import "server-only";
import { draftContextTexts } from "@/lib/ai/prompts/draft/input";
import type { Ctx } from "@/lib/auth/session";
import { AppError, toAppError } from "@/lib/db/errors";
import { normalizeBody, sanitizeHeader } from "@/lib/email/compose";
import { isTone, type Tone } from "@/lib/email/tones";
import { serverEnv } from "@/lib/env/server";
import { hasBlockingFlags, validateDraft, type DraftFlag } from "@/lib/email/validate";
import type { Json } from "@/types/database.types";
import { recordAudit } from "@/services/audit/audit";
import { loadDraftContext } from "./context";

export const EMAIL_TABS = {
  pending: { label: "Pending approval", statuses: ["pending_approval"] },
  approved: { label: "Approved", statuses: ["approved", "sending"] },
  sent: { label: "Sent", statuses: ["sent"] },
  rejected: { label: "Rejected", statuses: ["rejected"] },
  failed: { label: "Failed", statuses: ["failed", "delivery_unknown"] },
} as const;
export type EmailTab = keyof typeof EMAIL_TABS;
export const isEmailTab = (v: unknown): v is EmailTab =>
  typeof v === "string" && Object.hasOwn(EMAIL_TABS, v);

export type DraftStatus =
  "pending_approval" | "approved" | "rejected" | "sending" | "sent" | "failed" | "delivery_unknown";

export const tabForStatus = (status: string): EmailTab =>
  (Object.entries(EMAIL_TABS).find(([, t]) =>
    (t.statuses as readonly string[]).includes(status),
  )?.[0] ?? "pending") as EmailTab;

/** Our RPCs raise readable messages for state errors; show those. */
function rpcError(error: { code?: string; message?: string }): AppError {
  const mapped = toAppError(error);
  if (["invalid_state", "conflict", "rate_limited"].includes(mapped.kind) && error.message) {
    const msg = error.message.charAt(0).toUpperCase() + error.message.slice(1);
    return new AppError(mapped.kind, msg.endsWith(".") ? msg : `${msg}.`, error);
  }
  return mapped;
}

export const parseFlags = (value: Json): DraftFlag[] =>
  Array.isArray(value)
    ? value.filter(
        (f): f is DraftFlag =>
          !!f && typeof f === "object" && !Array.isArray(f) && typeof f.message === "string",
      )
    : [];

export type DraftListItem = {
  id: string;
  leadId: string;
  leadName: string;
  company: string | null;
  subject: string;
  preview: string;
  tone: Tone;
  status: DraftStatus;
  version: number;
  flags: number;
  blocking: boolean;
  isSimulated: boolean;
  deliverySimulated: boolean;
  updatedAt: string;
  sentAt: string | null;
};

export async function listDrafts(
  ctx: Ctx,
  tab: EmailTab,
): Promise<{ items: DraftListItem[]; counts: Record<EmailTab, number> }> {
  const ws = ctx.workspace.id;
  const [{ data: rows, error }, { data: all, error: countError }] = await Promise.all([
    ctx.supabase
      .from("email_drafts")
      .select(
        "id, lead_id, subject, body, tone, status, version, validation_flags, is_simulated, delivery_provider, updated_at, sent_at",
      )
      .eq("workspace_id", ws)
      .in("status", [...EMAIL_TABS[tab].statuses])
      .order(tab === "sent" ? "sent_at" : "updated_at", { ascending: false })
      .limit(200),
    ctx.supabase.from("email_drafts").select("status").eq("workspace_id", ws).limit(5000),
  ]);
  if (error) throw toAppError(error);
  if (countError) throw toAppError(countError);

  const counts = { pending: 0, approved: 0, sent: 0, rejected: 0, failed: 0 } as Record<
    EmailTab,
    number
  >;
  for (const r of all ?? []) counts[tabForStatus(r.status)]++;

  const leadIds = [...new Set((rows ?? []).map((r) => r.lead_id))];
  const { data: leads, error: leadError } = leadIds.length
    ? await ctx.supabase
        .from("leads")
        .select("id, full_name, company_name")
        .eq("workspace_id", ws)
        .in("id", leadIds)
    : { data: [], error: null };
  if (leadError) throw toAppError(leadError);
  const byId = new Map((leads ?? []).map((l) => [l.id, l]));

  return {
    counts,
    items: (rows ?? []).map((r) => {
      const flags = parseFlags(r.validation_flags);
      const lead = byId.get(r.lead_id);
      return {
        id: r.id,
        leadId: r.lead_id,
        leadName: lead?.full_name ?? "Unknown lead",
        company: lead?.company_name ?? null,
        subject: r.subject,
        preview: r.body.replace(/\s+/g, " ").slice(0, 140),
        tone: r.tone as Tone,
        status: r.status as DraftStatus,
        version: r.version,
        flags: flags.length,
        blocking: hasBlockingFlags(flags),
        isSimulated: r.is_simulated,
        deliverySimulated: r.delivery_provider === "simulated",
        updatedAt: r.updated_at,
        sentAt: r.sent_at,
      };
    }),
  };
}

export type DraftHistoryEntry = {
  id: string;
  kind: "approved" | "rejected" | "revoked" | "send";
  at: string;
  actor: string | null;
  version: number | null;
  detail: string | null;
  recipient: string | null;
};

export type DraftDetail = {
  id: string;
  subject: string;
  body: string;
  tone: Tone;
  status: DraftStatus;
  version: number;
  contentHash: string;
  flags: DraftFlag[];
  isSimulated: boolean;
  promptVersion: string | null;
  model: string | null;
  deliveryProvider: "gmail" | "simulated" | null;
  providerMessageId: string | null;
  sentAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
  lead: {
    id: string;
    fullName: string;
    email: string;
    jobTitle: string | null;
    company: string | null;
    message: string | null;
    qualification: string;
    score: number | null;
    stage: string;
    archived: boolean;
  };
  assessment: { summary: string | null; nextAction: string | null; simulated: boolean } | null;
  history: DraftHistoryEntry[];
  /** A generation or send job still queued or running for this draft. */
  activeJob: { id: string; type: "ai.email_draft" | "email.send" } | null;
};

export async function getDraftDetail(ctx: Ctx, draftId: string): Promise<DraftDetail> {
  const ws = ctx.workspace.id;
  const { data: d, error } = await ctx.supabase
    .from("email_drafts")
    .select("*")
    .eq("workspace_id", ws)
    .eq("id", draftId)
    .maybeSingle();
  if (error) throw toAppError(error);
  if (!d) throw new AppError("not_found", "That draft doesn't exist in this workspace.");

  const [lead, assessment, approvals, jobs] = await Promise.all([
    ctx.supabase
      .from("leads")
      .select(
        "id, full_name, email, job_title, company_name, message, qualification, ai_score, pipeline_stage, archived_at",
      )
      .eq("workspace_id", ws)
      .eq("id", d.lead_id)
      .single(),
    ctx.supabase
      .from("lead_assessments")
      .select("summary, next_action, is_simulated")
      .eq("workspace_id", ws)
      .eq("lead_id", d.lead_id)
      .eq("kind", "ai")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    ctx.supabase
      .from("email_approvals")
      .select("id, decision, draft_version, recipient, reason, actor_id, created_at")
      .eq("workspace_id", ws)
      .eq("draft_id", draftId)
      .order("created_at", { ascending: false }),
    ctx.supabase
      .from("automation_jobs")
      .select("id, type, status, last_error, created_by, created_at, finished_at, payload")
      .eq("workspace_id", ws)
      .eq("lead_id", d.lead_id)
      .in("type", ["email.send", "ai.email_draft"])
      .order("created_at", { ascending: false })
      .limit(50),
  ]);
  for (const r of [lead, assessment, approvals, jobs]) if (r.error) throw toAppError(r.error);

  const mine = (jobs.data ?? []).filter((j) => {
    const p = j.payload as { draftId?: unknown } | null;
    return p?.draftId === draftId;
  });
  const actorIds = [
    ...new Set(
      [...(approvals.data ?? []).map((a) => a.actor_id), ...mine.map((j) => j.created_by)].filter(
        (x): x is string => !!x,
      ),
    ),
  ];
  const { data: profiles } = actorIds.length
    ? await ctx.supabase.from("profiles").select("id, display_name").in("id", actorIds)
    : { data: [] };
  const nameOf = (id: string | null) =>
    !id
      ? null
      : id === ctx.user.id
        ? "You"
        : (profiles?.find((p) => p.id === id)?.display_name ?? "A teammate");

  const history: DraftHistoryEntry[] = [
    ...(approvals.data ?? []).map((a) => ({
      id: a.id,
      kind: a.decision as "approved" | "rejected" | "revoked",
      at: a.created_at,
      actor: nameOf(a.actor_id),
      version: a.draft_version,
      detail: a.reason,
      recipient: a.recipient,
    })),
    ...mine
      .filter((j) => j.type === "email.send")
      .map((j) => ({
        id: j.id,
        kind: "send" as const,
        at: j.created_at,
        actor: nameOf(j.created_by),
        version: (j.payload as { version?: number } | null)?.version ?? null,
        detail:
          j.status === "succeeded"
            ? d.delivery_provider === "gmail"
              ? "Sent via Gmail"
              : "Sent (simulated)"
            : j.status === "needs_review"
              ? "Outcome unknown"
              : j.status === "failed" || j.status === "dead"
                ? (j.last_error ?? "Failed")
                : "In progress",
        recipient: null,
      })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  const active =
    (jobs.data ?? []).find(
      (j) =>
        ["queued", "running"].includes(j.status) &&
        ((j.payload as { draftId?: unknown } | null)?.draftId === draftId ||
          (j.type === "ai.email_draft" && !(j.payload as { draftId?: unknown } | null)?.draftId)),
    ) ?? null;

  const l = lead.data!;
  return {
    id: d.id,
    subject: d.subject,
    body: d.body,
    tone: d.tone as Tone,
    status: d.status as DraftStatus,
    version: d.version,
    contentHash: d.content_hash,
    flags: parseFlags(d.validation_flags),
    isSimulated: d.is_simulated,
    promptVersion: d.prompt_version,
    model: d.model,
    deliveryProvider: d.delivery_provider as DraftDetail["deliveryProvider"],
    providerMessageId: d.provider_message_id,
    sentAt: d.sent_at,
    lastError: d.last_error,
    createdAt: d.created_at,
    updatedAt: d.updated_at,
    lead: {
      id: l.id,
      fullName: l.full_name,
      email: l.email,
      jobTitle: l.job_title,
      company: l.company_name,
      message: l.message,
      qualification: l.qualification,
      score: l.ai_score,
      stage: l.pipeline_stage,
      archived: !!l.archived_at,
    },
    assessment: assessment.data
      ? {
          summary: assessment.data.summary,
          nextAction: assessment.data.next_action,
          simulated: assessment.data.is_simulated,
        }
      : null,
    history,
    activeJob: active
      ? { id: active.id, type: active.type as "ai.email_draft" | "email.send" }
      : null,
  };
}

/** Enqueues draft generation (new draft, or a new version of `draftId`). */
export async function requestDraft(
  ctx: Ctx,
  input: { leadId: string; tone: Tone; draftId?: string | null },
  requestId: string,
): Promise<{ jobId: string; reused: boolean }> {
  if (!ctx.can("ai.run")) throw new AppError("forbidden", "Your role can't generate drafts.");
  const ws = ctx.workspace.id;
  const { data: lead, error } = await ctx.supabase
    .from("leads")
    .select("id, archived_at")
    .eq("workspace_id", ws)
    .eq("id", input.leadId)
    .maybeSingle();
  if (error) throw toAppError(error);
  if (!lead) throw new AppError("not_found", "That lead doesn't exist in this workspace.");
  if (lead.archived_at) throw new AppError("invalid_state", "Restore the lead before drafting.");

  if (input.draftId) {
    const { data: draft, error: dErr } = await ctx.supabase
      .from("email_drafts")
      .select("status")
      .eq("workspace_id", ws)
      .eq("lead_id", input.leadId)
      .eq("id", input.draftId)
      .maybeSingle();
    if (dErr) throw toAppError(dErr);
    if (!draft) throw new AppError("not_found", "That draft no longer exists.");
    if (["sending", "sent", "delivery_unknown"].includes(draft.status))
      throw new AppError("invalid_state", "A sent draft can't be regenerated.");
  }

  const { data: active, error: aErr } = await ctx.supabase
    .from("automation_jobs")
    .select("id")
    .eq("workspace_id", ws)
    .eq("lead_id", input.leadId)
    .eq("type", "ai.email_draft")
    .in("status", ["queued", "running"])
    .limit(1);
  if (aErr) throw toAppError(aErr);
  if (active?.[0]) return { jobId: active[0].id, reused: true };

  const idempotencyKey = `ai.email_draft:${input.leadId}:${requestId}`;
  const { data, error: insErr } = await ctx.supabase
    .from("automation_jobs")
    .insert({
      workspace_id: ws,
      type: "ai.email_draft",
      payload: { leadId: input.leadId, tone: input.tone, draftId: input.draftId ?? null },
      idempotency_key: idempotencyKey,
      lead_id: input.leadId,
      max_attempts: 3,
      created_by: ctx.user.id,
    })
    .select("id")
    .single();
  if (insErr?.code === "23505") {
    const { data: existing, error: e2 } = await ctx.supabase
      .from("automation_jobs")
      .select("id")
      .eq("workspace_id", ws)
      .eq("idempotency_key", idempotencyKey)
      .single();
    if (e2) throw toAppError(e2);
    return { jobId: existing.id, reused: true };
  }
  if (insErr) {
    const e = toAppError(insErr);
    if (e.kind === "rate_limited")
      throw new AppError(
        "rate_limited",
        "This demo workspace reached its limit of 30 AI runs per hour. Try again later.",
        insErr,
      );
    throw e;
  }
  await recordAudit(ctx, {
    action: input.draftId ? "email.draft_regenerate_requested" : "email.draft_requested",
    entityType: input.draftId ? "email_draft" : "lead",
    entityId: input.draftId ?? input.leadId,
    after: { tone: input.tone, jobId: data.id },
  });
  return { jobId: data.id, reused: false };
}

async function loadDraftForWrite(ctx: Ctx, draftId: string) {
  const { data, error } = await ctx.supabase
    .from("email_drafts")
    .select("id, lead_id, tone, status, version, content_hash, validation_flags")
    .eq("workspace_id", ctx.workspace.id)
    .eq("id", draftId)
    .maybeSingle();
  if (error) throw toAppError(error);
  if (!data) throw new AppError("not_found", "That draft doesn't exist in this workspace.");
  return data;
}

function requireApprover(ctx: Ctx) {
  if (!ctx.can("email.approve"))
    throw new AppError("forbidden", "Your role can't edit, approve or send emails.");
}

/** Saves an edit as a new version; re-validates it; revokes an approval. */
export async function editDraft(
  ctx: Ctx,
  draftId: string,
  input: { version: number; subject: string; body: string },
): Promise<{ version: number; revokedApproval: boolean; flags: DraftFlag[] }> {
  requireApprover(ctx);
  const current = await loadDraftForWrite(ctx, draftId);
  const subject = sanitizeHeader(input.subject);
  const body = normalizeBody(input.body);
  const context = await loadDraftContext(
    ctx.supabase,
    ctx.workspace.id,
    current.lead_id,
    current.tone as Tone,
  );
  const flags = validateDraft(
    { subject, body },
    { texts: context ? draftContextTexts(context.input) : [] },
  );
  const { data, error } = await ctx.supabase.rpc("edit_email_draft", {
    p_draft_id: draftId,
    p_expected_version: input.version,
    p_subject: subject,
    p_body: body,
    p_validation_flags: flags as unknown as Json,
  });
  if (error) throw rpcError(error);
  const changed = data.version !== current.version;
  if (changed) {
    await recordAudit(ctx, {
      action: "email.draft_edited",
      entityType: "email_draft",
      entityId: draftId,
      before: { version: current.version, status: current.status },
      after: { version: data.version, status: data.status },
    });
  }
  return {
    version: data.version,
    revokedApproval: changed && current.status === "approved",
    flags,
  };
}

export async function approveDraft(
  ctx: Ctx,
  draftId: string,
  input: { version: number; contentHash: string },
): Promise<void> {
  requireApprover(ctx);
  const current = await loadDraftForWrite(ctx, draftId);
  if (hasBlockingFlags(parseFlags(current.validation_flags)))
    throw new AppError("invalid_state", "Fix the flagged placeholders before approving.");
  const { data, error } = await ctx.supabase.rpc("approve_email_draft", {
    p_draft_id: draftId,
    p_version: input.version,
    p_content_hash: input.contentHash,
  });
  if (error) throw rpcError(error);
  await recordAudit(ctx, {
    action: "email.draft_approved",
    entityType: "email_draft",
    entityId: draftId,
    after: { version: data.draft_version, recipient: data.recipient, approvalId: data.id },
  });
}

export async function rejectDraft(
  ctx: Ctx,
  draftId: string,
  input: { version: number; reason: string | null },
): Promise<void> {
  requireApprover(ctx);
  const { data, error } = await ctx.supabase.rpc("reject_email_draft", {
    p_draft_id: draftId,
    p_version: input.version,
    p_reason: input.reason ?? undefined,
  });
  if (error) throw rpcError(error);
  await recordAudit(ctx, {
    action: "email.draft_rejected",
    entityType: "email_draft",
    entityId: draftId,
    after: { version: data.draft_version, reason: data.reason },
  });
}

/** Starts delivery of the approved version. Returns the send job to run. */
export async function sendDraft(
  ctx: Ctx,
  draftId: string,
  input: { version: number; contentHash: string },
): Promise<string> {
  requireApprover(ctx);
  const { data: jobId, error } = await ctx.supabase.rpc("request_email_send", {
    p_draft_id: draftId,
    p_version: input.version,
    p_content_hash: input.contentHash,
  });
  if (error) {
    const e = rpcError(error);
    if (e.kind === "rate_limited")
      throw new AppError(
        "rate_limited",
        "This workspace reached its limit of 20 emails per hour.",
        error,
      );
    throw e;
  }
  await recordAudit(ctx, {
    action: "email.send_requested",
    entityType: "email_draft",
    entityId: draftId,
    after: { version: input.version, jobId },
  });
  return jobId;
}

/** A person confirms what happened to a send with an unknown outcome. */
export async function resolveDelivery(
  ctx: Ctx,
  draftId: string,
  input: { delivered: boolean; note: string | null },
): Promise<void> {
  requireApprover(ctx);
  const { error } = await ctx.supabase.rpc("resolve_email_delivery", {
    p_draft_id: draftId,
    p_delivered: input.delivered,
    p_note: input.note ?? undefined,
  });
  if (error) throw rpcError(error);
  await recordAudit(ctx, {
    action: input.delivered ? "email.delivery_confirmed" : "email.delivery_not_sent",
    entityType: "email_draft",
    entityId: draftId,
    after: { note: input.note },
  });
}

/** How approved emails leave the app in this workspace. Demo is always simulated. */
export function deliveryMode(ctx: Ctx): "simulated" | "gmail" {
  return ctx.isDemo || serverEnv().EMAIL_DELIVERY !== "gmail" ? "simulated" : "gmail";
}

export type EmailSettings = { offering: string; defaultTone: Tone };

export async function getEmailSettings(ctx: Ctx): Promise<EmailSettings> {
  const { data, error } = await ctx.supabase
    .from("workspace_settings")
    .select("offering, default_tone")
    .eq("workspace_id", ctx.workspace.id)
    .maybeSingle();
  if (error) throw toAppError(error);
  return {
    offering: data?.offering ?? "",
    defaultTone: isTone(data?.default_tone) ? data.default_tone : "consultative",
  };
}

export async function defaultTone(ctx: Ctx): Promise<Tone> {
  return (await getEmailSettings(ctx)).defaultTone;
}

/** Admins describe what the team sells; drafts may only claim what this says. */
export async function updateEmailSettings(ctx: Ctx, input: EmailSettings): Promise<void> {
  const before = await getEmailSettings(ctx);
  const { data, error } = await ctx.supabase
    .from("workspace_settings")
    .update({ offering: input.offering, default_tone: input.defaultTone })
    .eq("workspace_id", ctx.workspace.id)
    .select("workspace_id");
  if (error) throw toAppError(error);
  if (!data?.length) throw new AppError("forbidden", "Only admins and owners can change this.");
  await recordAudit(ctx, {
    action: "workspace.email_settings_updated",
    entityType: "workspace",
    entityId: ctx.workspace.id,
    before,
    after: input,
  });
}
