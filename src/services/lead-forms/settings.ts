import "server-only";
import type { Ctx } from "@/lib/auth/session";
import { AppError, toAppError } from "@/lib/db/errors";
import { publicEnv } from "@/lib/env/public";
import { serverEnv } from "@/lib/env/server";
import { leadFormEmbedCode, leadFormUrl } from "@/lib/lead-forms/embed";
import type { LeadFormField, LeadFormTheme } from "@/lib/lead-forms/fields";
import type { LeadFormSettings } from "@/lib/validation/lead-form";
import { recordAudit } from "@/services/audit/audit";

export type LeadFormView = {
  id: string;
  publicKey: string;
  enabled: boolean;
  title: string;
  intro: string;
  buttonLabel: string;
  successMessage: string;
  fields: LeadFormField[];
  theme: LeadFormTheme;
  url: string;
  embedCode: string;
};

const COLUMNS =
  "id, public_key, enabled, title, intro, button_label, success_message, fields, theme";

/** Submissions are checked with LEAD_WEBHOOK_SECRET; without it the form cannot take any. */
export function leadFormsConfigured(): boolean {
  return Boolean(serverEnv().LEAD_WEBHOOK_SECRET);
}

function toView(row: {
  id: string;
  public_key: string;
  enabled: boolean;
  title: string;
  intro: string;
  button_label: string;
  success_message: string;
  fields: string[];
  theme: string;
}): LeadFormView {
  const site = publicEnv.NEXT_PUBLIC_SITE_URL;
  const theme = row.theme as LeadFormTheme;
  return {
    id: row.id,
    publicKey: row.public_key,
    enabled: row.enabled,
    title: row.title,
    intro: row.intro,
    buttonLabel: row.button_label,
    successMessage: row.success_message,
    fields: row.fields as LeadFormField[],
    theme,
    url: leadFormUrl(site, row.public_key),
    embedCode: leadFormEmbedCode(site, row.public_key, row.title, theme),
  };
}

/** The workspace's website form, or null until an admin creates it. */
export async function getLeadForm(ctx: Ctx): Promise<LeadFormView | null> {
  const { data, error } = await ctx.supabase
    .from("lead_forms")
    .select(COLUMNS)
    .eq("workspace_id", ctx.workspace.id)
    .maybeSingle();
  if (error) throw toAppError(error);
  return data ? toView(data) : null;
}

function requireManager(ctx: Ctx) {
  if (!ctx.can("workspace.manage")) {
    throw new AppError("forbidden", "Only admins and owners can change the website form.");
  }
}

/** Creates the form with its defaults (on, name, email, company and message). */
export async function createLeadForm(ctx: Ctx): Promise<LeadFormView> {
  requireManager(ctx);
  const { data, error } = await ctx.supabase
    .from("lead_forms")
    .insert({ workspace_id: ctx.workspace.id })
    .select(COLUMNS)
    .single();
  if (error) {
    if (error.code === "23505") {
      const existing = await getLeadForm(ctx);
      if (existing) return existing;
    }
    throw toAppError(error);
  }
  await recordAudit(ctx, {
    action: "lead_form.create",
    entityType: "lead_form",
    entityId: data.id,
  });
  return toView(data);
}

export async function updateLeadForm(ctx: Ctx, settings: LeadFormSettings): Promise<void> {
  requireManager(ctx);
  const { data, error } = await ctx.supabase
    .from("lead_forms")
    .update({
      enabled: settings.enabled,
      title: settings.title,
      intro: settings.intro,
      button_label: settings.buttonLabel,
      success_message: settings.successMessage,
      fields: settings.fields,
      theme: settings.theme,
    })
    .eq("workspace_id", ctx.workspace.id)
    .select("id")
    .maybeSingle();
  if (error) throw toAppError(error);
  if (!data) throw new AppError("not_found", "Create the website form first.");
  await recordAudit(ctx, {
    action: "lead_form.update",
    entityType: "lead_form",
    entityId: data.id,
    after: { enabled: settings.enabled, fields: settings.fields, theme: settings.theme },
  });
}

/** Replaces the public address; the old link and embed code stop working at once. */
export async function rotateLeadFormKey(ctx: Ctx): Promise<void> {
  requireManager(ctx);
  const { error } = await ctx.supabase.rpc("rotate_lead_form_key", {
    p_workspace_id: ctx.workspace.id,
  });
  if (error) throw toAppError(error);
}
