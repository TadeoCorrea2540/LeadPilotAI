"use server";

import { after } from "next/server";
import { refresh } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/auth/session";
import { userMessage } from "@/lib/db/errors";
import { TONES } from "@/lib/email/tones";
import type { DraftFlag } from "@/lib/email/validate";
import { recordId } from "@/lib/validation/ids";
import {
  approveDraft,
  editDraft,
  rejectDraft,
  requestDraft,
  resolveDelivery,
  sendDraft,
} from "@/services/email/drafts";
import { dispatchJob } from "@/services/jobs/dispatch";

export type EmailActionResult =
  { ok: true; message: string; flags?: DraftFlag[] } | { ok: false; message: string };

const version = z.number().int().min(1);
const hash = z.string().regex(/^[a-f0-9]{64}$/);

const draftEditSchema = z.object({
  subject: z
    .string()
    .trim()
    .min(1, "Add a subject.")
    .max(200, "Keep the subject under 200 characters.")
    .refine((s) => !/[\r\n]/.test(s), "The subject must be one line."),
  body: z.string().trim().min(1, "The email can't be empty.").max(10_000, "The email is too long."),
});

async function run<T>(fn: () => Promise<T>, message: string | ((r: T) => string)) {
  try {
    const result = await fn();
    refresh();
    return { ok: true as const, message: typeof message === "string" ? message : message(result) };
  } catch (error) {
    return { ok: false as const, message: userMessage(error) };
  }
}

/** Drafts a new email for a lead, or regenerates `draftId` in another tone. */
export async function requestDraftAction(
  leadId: string,
  tone: string,
  draftId: string | null,
  requestId: string,
): Promise<EmailActionResult> {
  const parsed = z
    .object({
      leadId: recordId,
      tone: z.enum(TONES),
      draftId: recordId.nullable(),
      requestId: recordId,
    })
    .safeParse({ leadId, tone, draftId, requestId });
  if (!parsed.success) return { ok: false, message: "Unknown lead or tone." };
  return run(
    async () => {
      const ctx = await requireMember("ai.run");
      const { jobId } = await requestDraft(ctx, parsed.data, parsed.data.requestId);
      after(() => dispatchJob(jobId));
    },
    draftId ? "Regenerating the draft…" : "Drafting an email…",
  );
}

export async function saveDraftAction(
  draftId: string,
  expectedVersion: number,
  subject: string,
  body: string,
): Promise<EmailActionResult> {
  if (!recordId.safeParse(draftId).success || !version.safeParse(expectedVersion).success)
    return { ok: false, message: "Unknown draft." };
  const parsed = draftEditSchema.safeParse({ subject, body });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]!.message };
  try {
    const ctx = await requireMember("email.approve");
    const result = await editDraft(ctx, draftId, { version: expectedVersion, ...parsed.data });
    refresh();
    return {
      ok: true,
      flags: result.flags,
      message: result.revokedApproval
        ? `Saved as v${result.version}. The approval was revoked; approve this version to send it.`
        : `Saved as v${result.version}.`,
    };
  } catch (error) {
    return { ok: false, message: userMessage(error) };
  }
}

export async function approveDraftAction(
  draftId: string,
  draftVersion: number,
  contentHash: string,
): Promise<EmailActionResult> {
  const parsed = z
    .object({ draftId: recordId, version, contentHash: hash })
    .safeParse({ draftId, version: draftVersion, contentHash });
  if (!parsed.success) return { ok: false, message: "Unknown draft." };
  return run(
    async () =>
      approveDraft(await requireMember("email.approve"), parsed.data.draftId, parsed.data),
    "Approved. Only this exact version can be sent.",
  );
}

export async function rejectDraftAction(
  draftId: string,
  draftVersion: number,
  reason: string,
): Promise<EmailActionResult> {
  const parsed = z
    .object({ draftId: recordId, version, reason: z.string().trim().max(1000) })
    .safeParse({ draftId, version: draftVersion, reason });
  if (!parsed.success) return { ok: false, message: "Keep the reason under 1,000 characters." };
  return run(
    async () =>
      rejectDraft(await requireMember("email.approve"), parsed.data.draftId, {
        version: parsed.data.version,
        reason: parsed.data.reason || null,
      }),
    "Draft rejected.",
  );
}

export async function sendDraftAction(
  draftId: string,
  draftVersion: number,
  contentHash: string,
): Promise<EmailActionResult> {
  const parsed = z
    .object({ draftId: recordId, version, contentHash: hash })
    .safeParse({ draftId, version: draftVersion, contentHash });
  if (!parsed.success) return { ok: false, message: "Unknown draft." };
  return run(async () => {
    const jobId = await sendDraft(
      await requireMember("email.approve"),
      parsed.data.draftId,
      parsed.data,
    );
    after(() => dispatchJob(jobId));
  }, "Sending…");
}

export async function resolveDeliveryAction(
  draftId: string,
  delivered: boolean,
  note: string,
): Promise<EmailActionResult> {
  const parsed = z
    .object({ draftId: recordId, delivered: z.boolean(), note: z.string().trim().max(500) })
    .safeParse({ draftId, delivered, note });
  if (!parsed.success) return { ok: false, message: "Keep the note under 500 characters." };
  return run(
    async () =>
      resolveDelivery(await requireMember("email.approve"), parsed.data.draftId, {
        delivered: parsed.data.delivered,
        note: parsed.data.note || null,
      }),
    delivered ? "Marked as sent." : "Marked as not sent. You can send it again.",
  );
}
