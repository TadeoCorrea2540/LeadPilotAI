"use server";

import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { recordId } from "@/lib/validation/ids";
import { requireMember } from "@/lib/auth/session";
import { userMessage } from "@/lib/db/errors";
import { fieldErrorsOf } from "@/lib/validation/auth";
import type { FormState } from "@/lib/validation/form-state";
import { leadInputSchema, noteSchema, overrideSchema } from "@/lib/validation/lead";
import { requestCrmSync } from "@/services/crm/sync";
import { dispatchJob } from "@/services/jobs/dispatch";
import {
  addLeadNote,
  createLead,
  searchLeads,
  setLeadsArchived,
  updateLead,
  type LeadSearchHit,
} from "@/services/leads/leads";
import { overrideScore, requestQualification } from "@/services/qualification/qualification";

export type LeadFormState = FormState & { duplicateOf?: string };

const LEAD_FIELDS = [
  "fullName",
  "email",
  "jobTitle",
  "phone",
  "companyName",
  "website",
  "message",
  "budget",
  "urgency",
] as const;

function formValues(formData: FormData): Record<string, string> {
  return Object.fromEntries(LEAD_FIELDS.map((k) => [k, String(formData.get(k) ?? "")]));
}

const idSchema = recordId;

/** Enqueues qualification and starts it right after the response (inline or n8n driver). */
async function startQualification(
  leadId: string,
  requestId: string,
  options: { refreshResearch?: boolean } = {},
) {
  const ctx = await requireMember("ai.run");
  const { jobId } = await requestQualification(ctx, leadId, requestId, options);
  after(() => dispatchJob(jobId));
  return jobId;
}

export async function createLeadAction(
  _: LeadFormState,
  formData: FormData,
): Promise<LeadFormState> {
  const values = formValues(formData);
  const parsed = leadInputSchema.safeParse(values);
  if (!parsed.success) {
    return { status: "error", fieldErrors: fieldErrorsOf(parsed.error), values };
  }
  let leadId: string;
  let qualifyError: string | null = null;
  try {
    const ctx = await requireMember("leads.write");
    const result = await createLead(ctx, parsed.data);
    if (result.kind === "duplicate") {
      return {
        status: "error",
        message: "An active lead with this email already exists.",
        duplicateOf: result.leadId,
        values,
      };
    }
    leadId = result.leadId;
    if (formData.get("qualifyNow") === "on" && ctx.can("ai.run")) {
      try {
        await startQualification(leadId, randomUUID());
      } catch (error) {
        qualifyError = userMessage(error);
      }
    }
  } catch (error) {
    return { status: "error", message: userMessage(error), values };
  }
  redirect(`/app/leads/${leadId}?created=1${qualifyError ? "&qualify=failed" : ""}`);
}

export async function updateLeadAction(
  leadId: string,
  _: LeadFormState,
  formData: FormData,
): Promise<LeadFormState> {
  const values = formValues(formData);
  if (!idSchema.safeParse(leadId).success)
    return { status: "error", message: "Unknown lead.", values };
  const parsed = leadInputSchema.safeParse(values);
  if (!parsed.success) {
    return { status: "error", fieldErrors: fieldErrorsOf(parsed.error), values };
  }
  try {
    await updateLead(await requireMember("leads.write"), leadId, parsed.data);
  } catch (error) {
    return { status: "error", message: userMessage(error), values };
  }
  redirect(`/app/leads/${leadId}?saved=1`);
}

export type ActionResult = { ok: true; message: string } | { ok: false; message: string };

export async function setLeadsArchivedAction(
  ids: string[],
  archived: boolean,
): Promise<ActionResult> {
  const parsed = z.array(idSchema).min(1).max(500).safeParse(ids);
  if (!parsed.success) return { ok: false, message: "Select between 1 and 500 leads." };
  try {
    const n = await setLeadsArchived(await requireMember("leads.write"), parsed.data, archived);
    refresh();
    const noun = n === 1 ? "lead" : "leads";
    return { ok: true, message: `${archived ? "Archived" : "Restored"} ${n} ${noun}.` };
  } catch (error) {
    return { ok: false, message: userMessage(error) };
  }
}

export async function qualifyLeadAction(
  leadId: string,
  requestId: string,
  refreshResearch = false,
): Promise<ActionResult> {
  if (!idSchema.safeParse(leadId).success || !idSchema.safeParse(requestId).success) {
    return { ok: false, message: "Unknown lead." };
  }
  try {
    await startQualification(leadId, requestId, { refreshResearch: refreshResearch === true });
  } catch (error) {
    return { ok: false, message: userMessage(error) };
  }
  refresh();
  return {
    ok: true,
    message: refreshResearch ? "Research and qualification started." : "Qualification started.",
  };
}

/** Queues a HubSpot sync for the lead (simulated in demos and without a token). */
export async function syncLeadToCrmAction(
  leadId: string,
  requestId: string,
): Promise<ActionResult> {
  if (!idSchema.safeParse(leadId).success || !idSchema.safeParse(requestId).success) {
    return { ok: false, message: "Unknown lead." };
  }
  try {
    const ctx = await requireMember("leads.write");
    const { jobId, reused } = await requestCrmSync(ctx, leadId, requestId);
    if (!reused) after(() => dispatchJob(jobId));
  } catch (error) {
    return { ok: false, message: userMessage(error) };
  }
  refresh();
  return { ok: true, message: "CRM sync started." };
}

export async function overrideScoreAction(
  assessmentId: string,
  _: FormState,
  formData: FormData,
): Promise<FormState> {
  const values = {
    score: String(formData.get("score") ?? ""),
    reason: String(formData.get("reason") ?? ""),
  };
  if (!idSchema.safeParse(assessmentId).success)
    return { status: "error", message: "Unknown assessment.", values };
  const parsed = overrideSchema.safeParse(values);
  if (!parsed.success) return { status: "error", fieldErrors: fieldErrorsOf(parsed.error), values };
  try {
    await overrideScore(await requireMember("score.override"), assessmentId, parsed.data);
  } catch (error) {
    return { status: "error", message: userMessage(error), values };
  }
  refresh();
  return {
    status: "success",
    message: "Score overridden. The AI assessment is kept in the history.",
  };
}

export async function addNoteAction(
  leadId: string,
  _: FormState,
  formData: FormData,
): Promise<FormState> {
  const values = { body: String(formData.get("body") ?? "") };
  if (!idSchema.safeParse(leadId).success)
    return { status: "error", message: "Unknown lead.", values };
  const parsed = noteSchema.safeParse(values);
  if (!parsed.success) return { status: "error", fieldErrors: fieldErrorsOf(parsed.error), values };
  try {
    await addLeadNote(await requireMember("leads.write"), leadId, parsed.data.body);
  } catch (error) {
    return { status: "error", message: userMessage(error), values };
  }
  refresh();
  return { status: "success", message: "Note added." };
}

export async function searchLeadsAction(term: string): Promise<LeadSearchHit[]> {
  if (typeof term !== "string") return [];
  try {
    return await searchLeads(await requireMember("data.view"), term);
  } catch {
    return [];
  }
}
