import "server-only";
import { z } from "zod";
import { AiError } from "@/lib/ai/errors";
import {
  buildPrompt,
  extractionOutputSchema,
  PROMPT_VERSION,
  SYSTEM_PROMPT,
} from "@/lib/ai/prompts/extract/v1";
import { simulateExtraction } from "@/lib/ai/prompts/extract/simulate";
import { aiProviderFor } from "@/lib/ai/registry";
import type { Ctx } from "@/lib/auth/session";
import { AppError, toAppError } from "@/lib/db/errors";
import { serverEnv } from "@/lib/env/server";
import {
  inboxFor,
  inboxLabel,
  inboxModeFor,
  type InboxMode,
} from "@/lib/integrations/gmail-inbox/registry";
import { InboxError, type InboxAdapter } from "@/lib/integrations/gmail-inbox/types";
import { toLeadFromEmail } from "@/lib/leads/email-lead";
import { logger } from "@/lib/logger";
import type { DbClient } from "@/lib/supabase/server";
import { generateWithUsage } from "@/services/ai/usage";
import { ExecutionRecorder } from "@/services/jobs/execution";
import { orchestrationOf, PermanentJobError, type JobHandler } from "@/services/jobs/types";

/** Messages read per check; the rest wait for the next one. */
export const MESSAGES_PER_CHECK = 20;
/** How often the scheduled check may run (cron calls more often). */
export const POLL_INTERVAL_MINUTES = 10;

export type InboxInfo = { mode: InboxMode; label: string | null };

export function inboxInfo(ctx: Ctx): InboxInfo {
  const mode = inboxModeFor({ id: ctx.workspace.id, isDemo: ctx.isDemo });
  return {
    mode,
    label: mode === "demo" ? "LeadPilot (sample inbox)" : mode === "gmail" ? inboxLabel() : null,
  };
}

export type InboundRow = {
  id: string;
  provider: "gmail" | "simulated";
  fromEmail: string | null;
  fromName: string | null;
  subject: string | null;
  receivedAt: string | null;
  status: "created" | "duplicate" | "not_a_lead" | "failed";
  reason: string | null;
  leadId: string | null;
  createdAt: string;
};

export async function listInboundMessages(ctx: Ctx, limit = 50): Promise<InboundRow[]> {
  const { data, error } = await ctx.supabase
    .from("inbound_messages")
    .select(
      "id, provider, from_email, from_name, subject, received_at, status, reason, lead_id, created_at",
    )
    .eq("workspace_id", ctx.workspace.id)
    .order("created_at", { ascending: false })
    .order("received_at", { ascending: false })
    .limit(limit);
  if (error) throw toAppError(error);
  return data.map((r) => ({
    id: r.id,
    provider: r.provider as InboundRow["provider"],
    fromEmail: r.from_email,
    fromName: r.from_name,
    subject: r.subject,
    receivedAt: r.received_at,
    status: r.status as InboundRow["status"],
    reason: r.reason,
    leadId: r.lead_id,
    createdAt: r.created_at,
  }));
}

/** The check already queued or running, if any. */
export async function activeInboxCheck(ctx: Ctx): Promise<string | null> {
  const { data, error } = await ctx.supabase
    .from("automation_jobs")
    .select("id")
    .eq("workspace_id", ctx.workspace.id)
    .eq("type", "gmail.ingest")
    .in("status", ["queued", "running"])
    .limit(1);
  if (error) throw toAppError(error);
  return data[0]?.id ?? null;
}

/** "Check inbox": queues one gmail.ingest job (reuses an active one). */
export async function requestInboxCheck(
  ctx: Ctx,
  requestId: string,
): Promise<{ jobId: string; reused: boolean }> {
  if (!ctx.can("leads.write")) throw new AppError("forbidden", "Your role can't import leads.");
  if (inboxInfo(ctx).mode === "not_configured")
    throw new AppError("invalid_state", "Gmail ingestion isn't set up for this workspace.");
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(requestId))
    throw new AppError("invalid_input", "Invalid request.");
  const active = await activeInboxCheck(ctx);
  if (active) return { jobId: active, reused: true };

  const { data, error } = await ctx.supabase
    .from("automation_jobs")
    .insert({
      workspace_id: ctx.workspace.id,
      type: "gmail.ingest",
      payload: { trigger: "manual" },
      idempotency_key: `gmail.ingest:${requestId}`,
      max_attempts: 3,
      created_by: ctx.user.id,
    })
    .select("id")
    .single();
  if (error?.code === "23505") {
    const again = await activeInboxCheck(ctx);
    if (again) return { jobId: again, reused: true };
  }
  if (error) throw toAppError(error);
  return { jobId: data.id, reused: false };
}

/**
 * Cron: queue a check for the one workspace that reads the real mailbox, at
 * most once per interval (the idempotency key is the interval). Returns the
 * job id when a new one was queued.
 */
export async function scheduleGmailPoll(db: DbClient, now = Date.now()): Promise<string | null> {
  const env = serverEnv();
  const ws = env.GMAIL_INGEST_WORKSPACE_ID;
  if (!ws || !env.GMAIL_INGEST_LABEL || !env.GOOGLE_REFRESH_TOKEN) return null;
  const slot = Math.floor(now / (POLL_INTERVAL_MINUTES * 60_000));
  const { data, error } = await db
    .from("automation_jobs")
    .insert({
      workspace_id: ws,
      type: "gmail.ingest",
      payload: { trigger: "schedule" },
      idempotency_key: `gmail.ingest:schedule:${slot}`,
      max_attempts: 3,
    })
    .select("id")
    .single();
  if (error?.code === "23505") return null;
  if (error) {
    logger.error("gmail.schedule_failed", { code: error.code });
    return null;
  }
  return data.id;
}

const payloadSchema = z.object({ trigger: z.enum(["manual", "schedule"]).default("manual") });

type Tally = { created: number; duplicate: number; not_a_lead: number; failed: number };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function summarize(t: Tally, skipped: number) {
  const parts = [
    plural(t.created, "new lead"),
    t.duplicate ? plural(t.duplicate, "duplicate") : null,
    t.not_a_lead ? `${t.not_a_lead} not a lead` : null,
    t.failed ? plural(t.failed, "unusable message") : null,
    skipped ? `${skipped} already read` : null,
  ];
  return parts.filter(Boolean).join(", ");
}

/**
 * Workflow F: reads the label's newest messages, skips ones already recorded,
 * and for each new one records a run: read → extract (AI, untrusted input) →
 * check duplicates → record the message and create the lead in one RPC, which
 * also queues qualification (workflow B). Recording is keyed by message id,
 * so a repeat read changes nothing. A transient failure stops the check
 * (unrecorded messages are read again on retry).
 */
export const gmailIngestHandler: JobHandler = async (db, job, deps) => {
  const trigger = payloadSchema.parse(job.payload ?? {}).trigger;
  const { data: workspace, error: wsError } = await db
    .from("workspaces")
    .select("id, is_demo")
    .eq("id", job.workspace_id)
    .single();
  if (wsError) throw wsError;

  let inbox: InboxAdapter;
  try {
    inbox = deps.inbox ?? inboxFor({ id: workspace.id, isDemo: workspace.is_demo });
  } catch (error) {
    throw new PermanentJobError(
      error instanceof InboxError ? error.message : "Gmail ingestion isn't configured.",
      false,
    );
  }
  const provider = deps.aiProvider ?? aiProviderFor({ isDemo: workspace.is_demo }).provider;
  const providerName = inbox.simulated ? "simulated" : "gmail";

  const refs = await inbox.listMessages(MESSAGES_PER_CHECK).catch((error: unknown) => {
    if (error instanceof InboxError && !error.transient)
      throw new PermanentJobError(error.message, false);
    throw error;
  });
  const { data: known, error: knownError } = await db
    .from("inbound_messages")
    .select("message_id")
    .eq("workspace_id", job.workspace_id)
    .eq("provider", providerName)
    .in(
      "message_id",
      refs.map((r) => r.id),
    );
  if (knownError) throw knownError;
  const seen = new Set(known.map((k) => k.message_id));
  // Oldest first, so leads arrive in the order the emails did.
  const fresh = refs.filter((r) => !seen.has(r.id)).reverse();

  const tally: Tally = { created: 0, duplicate: 0, not_a_lead: 0, failed: 0 };
  const followUpJobIds: string[] = [];

  for (const ref of fresh) {
    const exec = await ExecutionRecorder.start(db, {
      workspaceId: job.workspace_id,
      workflowKey: "gmail_ingestion",
      trigger: job.attempts > 1 ? "retry" : trigger === "schedule" ? "schedule" : "manual",
      jobId: job.id,
      correlationId: job.correlation_id,
      isSimulated: inbox.simulated,
      ...orchestrationOf(deps),
    });
    try {
      const message = await exec.step("receive", "trigger", async (detail) => {
        detail.provider = providerName;
        detail.label = inbox.label;
        const m = await inbox.getMessage(ref.id);
        detail.has_sender = m.fromEmail !== null;
        detail.body_chars = m.text.length;
        return m;
      });

      const extracted = await exec.step("validate_payload", "ai", async (detail) => {
        if (!message.fromEmail) {
          detail.outcome = "failed";
          return { kind: "failed", reason: "The message has no usable sender address." } as const;
        }
        const input = {
          fromName: message.fromName,
          fromEmail: message.fromEmail,
          subject: message.subject,
          text: message.text,
        };
        const env = serverEnv();
        const result = await generateWithUsage(
          db,
          provider,
          {
            task: "extraction",
            schema: extractionOutputSchema,
            system: SYSTEM_PROMPT,
            input: buildPrompt(input),
            model: env.AI_MODEL_QUALIFY,
            maxTokens: 1_024,
            effort: "low",
            simulate: () => simulateExtraction(input),
          },
          { workspaceId: job.workspace_id, correlationId: job.correlation_id },
        );
        detail.prompt_version = PROMPT_VERSION;
        detail.model = result.model;
        const mapped = toLeadFromEmail(message, result.data);
        detail.outcome = mapped.kind;
        if (mapped.kind === "lead" && mapped.dropped.length) detail.dropped = mapped.dropped;
        return mapped;
      });

      await exec.step("deduplicate", "database", async (detail) => {
        if (extracted.kind !== "lead") {
          detail.match = "skipped";
          return;
        }
        const { data, error } = await db
          .from("leads")
          .select("id")
          .eq("workspace_id", job.workspace_id)
          .eq("email_normalized", extracted.lead.email)
          .is("archived_at", null)
          .limit(1);
        if (error) throw error;
        detail.match = data[0] ? "email" : "none";
      });

      const recorded = await exec.step("create_lead", "database", async (detail) => {
        const { data, error } = await db.rpc("record_inbound_message", {
          p_workspace_id: job.workspace_id,
          p_provider: providerName,
          p_message: {
            message_id: message.id,
            thread_id: message.threadId,
            from_email: message.fromEmail,
            from_name: message.fromName,
            subject: message.subject,
            received_at: message.receivedAt?.toISOString() ?? null,
          },
          p_lead: extracted.kind === "lead" ? extracted.lead : null,
          p_status: extracted.kind === "lead" ? "created" : extracted.kind,
          p_reason: extracted.kind === "lead" ? undefined : extracted.reason,
          p_correlation_id: job.correlation_id ?? undefined,
        });
        if (error) throw error;
        const value = (data ?? {}) as Record<string, unknown>;
        detail.outcome = value.status;
        return value;
      });

      const status = String(recorded.status);
      if (status === "created") tally.created++;
      else if (status === "duplicate") tally.duplicate++;
      else if (status === "not_a_lead") tally.not_a_lead++;
      else if (status === "failed") tally.failed++;
      if (typeof recorded.qualification_job_id === "string")
        followUpJobIds.push(recorded.qualification_job_id);
      await exec.finish("succeeded", undefined, {
        leadId: typeof recorded.lead_id === "string" ? recorded.lead_id : null,
      });
    } catch (error) {
      const message =
        error instanceof InboxError ||
        error instanceof AiError ||
        error instanceof PermanentJobError
          ? error.message
          : "Reading the message failed unexpectedly.";
      await exec.finish("failed", message);
      // Demo lead cap: stop quietly, nothing more can be created.
      if ((error as { code?: string }).code === "54000") {
        throw new PermanentJobError("This demo workspace reached its lead limit.", false);
      }
      if (error instanceof InboxError && error.kind === "not_found") {
        tally.failed++;
        continue; // deleted between list and read
      }
      throw error instanceof InboxError && !error.transient
        ? new PermanentJobError(error.message, false)
        : error;
    }
  }

  const summary = fresh.length
    ? summarize(tally, refs.length - fresh.length)
    : `No new messages in ${inbox.label}`;
  return {
    status: "succeeded",
    summary: `${inbox.simulated ? "Simulated: " : ""}${summary}`,
    notify: tally.created
      ? {
          title: `${plural(tally.created, "new lead")} from ${inbox.simulated ? "the sample inbox" : "Gmail"}`,
          body: summary,
          link: "/app/leads/import",
        }
      : undefined,
    followUpJobIds,
  };
};
