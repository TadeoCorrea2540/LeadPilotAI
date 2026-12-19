import "server-only";
import { z } from "zod";
import { AiError } from "@/lib/ai/errors";
import { aiProviderFor } from "@/lib/ai/registry";
import { draftContextTexts } from "@/lib/ai/prompts/draft/input";
import { simulateDraft } from "@/lib/ai/prompts/draft/simulate";
import {
  PROMPT_VERSION,
  SYSTEM_PROMPT,
  buildPrompt,
  draftOutputSchema,
  toDraft,
} from "@/lib/ai/prompts/draft/v1";
import { contentHash, fillPlaceholders, firstNameOf } from "@/lib/email/compose";
import { TONES } from "@/lib/email/tones";
import { validateDraft, type DraftFlag } from "@/lib/email/validate";
import { serverEnv } from "@/lib/env/server";
import { emailSenderFor } from "@/lib/integrations/email/registry";
import { EmailSendError, type EmailSender } from "@/lib/integrations/email/types";
import { logger } from "@/lib/logger";
import type { DbClient } from "@/lib/supabase/server";
import { recordId } from "@/lib/validation/ids";
import type { Json } from "@/types/database.types";
import { generateWithUsage } from "@/services/ai/usage";
import { ExecutionRecorder } from "@/services/jobs/execution";
import {
  orchestrationOf,
  PermanentJobError,
  type Job,
  type JobHandler,
} from "@/services/jobs/types";
import { loadDraftContext, senderNameFor } from "./context";

const draftPayload = z.object({
  leadId: recordId,
  tone: z.enum(TONES),
  draftId: recordId.nullish(),
});

async function isDemoWorkspace(db: DbClient, workspaceId: string) {
  const { data, error } = await db
    .from("workspaces")
    .select("is_demo")
    .eq("id", workspaceId)
    .single();
  if (error) throw error;
  return data.is_demo;
}

/**
 * Generates (or regenerates) a follow-up email draft. The draft lands in
 * pending_approval; nothing is ever sent from here.
 */
export const generateDraftHandler: JobHandler = async (db, job, deps) => {
  const payload = draftPayload.safeParse(job.payload);
  if (!payload.success) throw new PermanentJobError("Job payload is invalid.", false);
  const { leadId, tone, draftId } = payload.data;
  const ws = job.workspace_id;

  const provider =
    deps.aiProvider ?? aiProviderFor({ isDemo: await isDemoWorkspace(db, ws) }).provider;
  const exec = await ExecutionRecorder.start(db, {
    workspaceId: ws,
    workflowKey: "email_generation",
    trigger: job.attempts > 1 ? "retry" : "manual",
    jobId: job.id,
    leadId,
    correlationId: job.correlation_id,
    isSimulated: provider.simulated,
    ...orchestrationOf(deps),
  });

  try {
    const { context, senderName } = await exec.step("load_context", "database", async (detail) => {
      const context = await loadDraftContext(db, ws, leadId, tone);
      if (!context || context.lead.archived)
        throw new PermanentJobError("The lead was archived or deleted.", false);
      if (draftId) {
        const { data: draft, error } = await db
          .from("email_drafts")
          .select("status")
          .eq("workspace_id", ws)
          .eq("lead_id", leadId)
          .eq("id", draftId)
          .maybeSingle();
        if (error) throw error;
        if (!draft) throw new PermanentJobError("The draft no longer exists.", false);
        if (["sending", "sent", "delivery_unknown"].includes(draft.status))
          throw new PermanentJobError(
            "The draft was already sent; it can't be regenerated.",
            false,
          );
      }
      detail.tone = tone;
      detail.regenerate = !!draftId;
      detail.researchSources = context.input.research.length;
      detail.offering = context.input.offering.trim() !== "";
      return { context, senderName: await senderNameFor(db, ws, job.created_by) };
    });

    const model = provider.simulated ? "fixture:email_draft" : serverEnv().AI_MODEL_DRAFT;
    const result = await exec.step("generate_draft", "ai", async (detail) => {
      detail.provider = provider.name;
      detail.promptVersion = PROMPT_VERSION;
      detail.simulated = provider.simulated;
      const r = await generateWithUsage(
        db,
        provider,
        {
          task: "email_draft",
          schema: draftOutputSchema,
          system: SYSTEM_PROMPT,
          input: buildPrompt(context.input),
          model,
          maxTokens: 4000,
          effort: "medium",
          simulate: () => simulateDraft(context.input),
        },
        { workspaceId: ws, leadId, correlationId: job.correlation_id, createdBy: job.created_by },
      ).catch((error: unknown) => {
        if (error instanceof AiError) detail.errorCode = error.code;
        throw error;
      });
      detail.model = r.model;
      detail.latencyMs = r.latencyMs;
      return r;
    });

    const draft = await exec.step("validate_draft", "validation", (detail) => {
      const cleaned = toDraft(result.data, context.input);
      const names = { firstName: firstNameOf(context.lead.fullName), senderName };
      const subject = fillPlaceholders(cleaned.subject, names);
      const body = fillPlaceholders(cleaned.body, names);
      const flags: DraftFlag[] = [
        ...validateDraft({ subject, body }, { texts: draftContextTexts(context.input) }),
        ...cleaned.unsupportedFacts.map((fact): DraftFlag => ({
          code: "unsupported_personalization",
          severity: "warning",
          message: "The draft relies on a fact that isn't in any provided source.",
          excerpt: fact.slice(0, 120),
        })),
      ];
      if (!subject || !body) throw new PermanentJobError("The AI returned an empty email.", false);
      detail.flags = flags.length;
      detail.blocking = flags.filter((f) => f.severity === "error").length;
      return { subject, body, flags };
    });

    const saved = await exec.step("save_draft", "database", async (detail) => {
      const { data, error } = await db.rpc("save_generated_draft", {
        p_workspace_id: ws,
        p_lead_id: leadId,
        p_draft_id: draftId ?? undefined,
        p_subject: draft.subject,
        p_body: draft.body,
        p_tone: tone,
        p_validation_flags: draft.flags as unknown as Json,
        p_generation_assessment_id: context.assessmentId ?? undefined,
        p_prompt_version: PROMPT_VERSION,
        p_model: result.model,
        p_is_simulated: result.simulated,
        p_actor_id: job.created_by ?? undefined,
      });
      if (error) {
        if (error.code === "55000")
          throw new PermanentJobError(
            "The draft was sent meanwhile; it can't be regenerated.",
            false,
          );
        throw error;
      }
      detail.version = data.version;
      detail.status = data.status;
      return data;
    });

    await exec.finish("succeeded");
    return {
      status: "succeeded",
      summary: `Draft v${saved.version} ready for approval`,
      notify: {
        title: "Email draft ready for approval",
        body: `${saved.subject}${draft.flags.length ? ` · ${draft.flags.length} item(s) to check` : ""}`,
        link: `/app/email?draft=${saved.id}`,
      },
    };
  } catch (error) {
    const message =
      error instanceof AiError || error instanceof PermanentJobError
        ? error.message
        : "Draft generation failed unexpectedly.";
    await exec.finish("failed", message);
    if (error instanceof AiError && !error.transient) throw new PermanentJobError(message, false);
    throw error;
  }
};

const sendPayload = z.object({
  draftId: recordId,
  version: z.number().int().min(1),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
  approvalId: recordId,
});

async function failSend(db: DbClient, draftId: string, message: string, outcomeUnknown: boolean) {
  const { error } = await db.rpc("fail_email_send", {
    p_draft_id: draftId,
    p_error: message,
    p_outcome_unknown: outcomeUnknown,
  });
  if (error) logger.error("email.fail_send_failed", { code: error.code, draftId });
}

/** Message-ID that identifies this exact attempt in the sender's mailbox. */
export const sendMessageId = (job: Pick<Job, "id">, draftId: string, version: number) =>
  `${draftId}.v${version}.${job.id}@leadpilot.invalid`;

/**
 * Delivers one approved draft. Re-checks the approval binding right before
 * sending, never retries, and parks an uncertain outcome for a human.
 */
export const sendEmailHandler: JobHandler = async (db, job, deps) => {
  const parsed = sendPayload.safeParse(job.payload);
  if (!parsed.success) throw new PermanentJobError("Job payload is invalid.", false);
  const p = parsed.data;
  const ws = job.workspace_id;

  let sender: EmailSender;
  try {
    sender = deps.emailSender ?? emailSenderFor({ isDemo: await isDemoWorkspace(db, ws) }).sender;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Email delivery is not configured.";
    await failSend(db, p.draftId, message, false);
    throw new PermanentJobError(message, false);
  }

  const exec = await ExecutionRecorder.start(db, {
    workspaceId: ws,
    workflowKey: "email_delivery",
    trigger: "manual",
    jobId: job.id,
    leadId: job.lead_id,
    correlationId: job.correlation_id,
    isSimulated: sender.simulated,
    ...orchestrationOf(deps),
  });

  try {
    const target = await exec.step("verify_approval", "validation", async (detail) => {
      const { data: draft, error } = await db
        .from("email_drafts")
        .select("id, lead_id, status, version, subject, body, content_hash")
        .eq("workspace_id", ws)
        .eq("id", p.draftId)
        .maybeSingle();
      if (error) throw error;
      const reject = async (why: string) => {
        await failSend(db, p.draftId, why, false);
        throw new PermanentJobError(why, false);
      };
      if (!draft) throw new PermanentJobError("The draft no longer exists.", false);
      if (draft.status !== "sending")
        throw new PermanentJobError("The draft is not queued for sending.", false);
      if (
        draft.version !== p.version ||
        draft.content_hash !== p.contentHash ||
        contentHash(draft.subject, draft.body) !== p.contentHash
      ) {
        return reject("The draft changed after it was approved; approve it again.");
      }

      const [{ data: approval, error: aErr }, { data: lead, error: lErr }] = await Promise.all([
        db
          .from("email_approvals")
          .select("id, decision, draft_version, content_hash, recipient")
          .eq("workspace_id", ws)
          .eq("draft_id", draft.id)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(1)
          .maybeSingle(),
        db
          .from("leads")
          .select("email, archived_at")
          .eq("workspace_id", ws)
          .eq("id", draft.lead_id)
          .single(),
      ]);
      if (aErr) throw aErr;
      if (lErr) throw lErr;
      if (
        !approval ||
        approval.id !== p.approvalId ||
        approval.decision !== "approved" ||
        approval.draft_version !== draft.version ||
        approval.content_hash !== draft.content_hash
      ) {
        return reject("This version of the draft is no longer approved.");
      }
      if (
        lead.archived_at ||
        lead.email.trim().toLowerCase() !== approval.recipient.trim().toLowerCase()
      ) {
        return reject("The recipient changed since approval; approve the draft again.");
      }
      detail.version = draft.version;
      detail.provider = sender.name;
      return { draft, to: approval.recipient };
    });

    const sent = await exec.step("send_email", "integration", async (detail) => {
      detail.provider = sender.name;
      detail.simulated = sender.simulated;
      try {
        const r = await sender.send({
          to: target.to,
          subject: target.draft.subject,
          body: target.draft.body,
          messageId: sendMessageId(job, target.draft.id, target.draft.version),
        });
        detail.providerMessageId = r.providerMessageId;
        return r;
      } catch (error) {
        // Anything other than a classified failure might have reached the provider.
        const unknown = !(error instanceof EmailSendError) || error.outcomeUnknown;
        const message =
          error instanceof EmailSendError
            ? error.message
            : "The send failed unexpectedly; it may have gone out.";
        detail.outcomeUnknown = unknown;
        await failSend(db, target.draft.id, message, unknown);
        throw new EmailSendError(message, unknown);
      }
    });

    await exec.step("record_delivery", "database", async () => {
      const { error } = await db.rpc("complete_email_send", {
        p_draft_id: target.draft.id,
        p_provider: sent.provider,
        p_provider_message_id: sent.providerMessageId,
        p_actor_id: job.created_by ?? undefined,
      });
      if (error) {
        // It went out, but we couldn't record it: let a person confirm.
        await failSend(
          db,
          target.draft.id,
          `Sent (${sent.provider} id ${sent.providerMessageId}) but recording it failed; confirm it as sent.`,
          true,
        );
        throw new EmailSendError("The email was sent but recording it failed.", true);
      }
    });

    await exec.finish("succeeded");
    return {
      status: "succeeded",
      summary: sent.simulated ? "Simulated send recorded" : `Sent via ${sent.provider}`,
    };
  } catch (error) {
    if (error instanceof EmailSendError && error.outcomeUnknown) {
      await exec.finish("needs_review", error.message);
      return {
        status: "needs_review",
        summary: error.message,
        notify: {
          title: "Email delivery needs confirmation",
          body: `${error.message} Check the mailbox, then mark the email as sent or not sent. It will not be retried automatically.`,
        },
      };
    }
    const message =
      error instanceof EmailSendError || error instanceof PermanentJobError
        ? error.message
        : "The send failed before reaching the provider.";
    await exec.finish("failed", message);
    if (!(error instanceof EmailSendError) && !(error instanceof PermanentJobError)) {
      // A database error before the send: nothing went out.
      await failSend(db, p.draftId, message, false);
    }
    throw new PermanentJobError(message, false);
  }
};
