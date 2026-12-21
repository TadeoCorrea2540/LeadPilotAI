import "server-only";
import { serverEnv } from "@/lib/env/server";
import { LEAD_FORM_KEY, type LeadFormField, type LeadFormTheme } from "@/lib/lead-forms/fields";
import { issueLeadFormToken } from "@/lib/lead-forms/token";
import { logger } from "@/lib/logger";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type PublicLeadForm = {
  title: string;
  intro: string;
  buttonLabel: string;
  successMessage: string;
  fields: LeadFormField[];
  theme: LeadFormTheme;
  workspaceName: string;
  isDemo: boolean;
  /** Fresh per page view; the submit endpoint requires it. */
  token: string;
};

/**
 * What the public form page shows. Null when the address is unknown, the form
 * is off, or this deployment cannot take submissions (no LEAD_WEBHOOK_SECRET).
 * Reads through `get_public_lead_form`, which returns nothing else of the workspace.
 */
export async function loadPublicLeadForm(publicKey: string): Promise<PublicLeadForm | null> {
  if (!LEAD_FORM_KEY.test(publicKey)) return null;
  const secret = serverEnv().LEAD_WEBHOOK_SECRET;
  if (!secret) return null;
  const db = await createSupabaseServerClient();
  const { data, error } = await db.rpc("get_public_lead_form", { p_key: publicKey });
  if (error) {
    logger.error("lead_form.load_failed", { code: error.code });
    throw new Error("Could not load the form.");
  }
  const row = data?.[0];
  if (!row) return null;
  return {
    title: row.title,
    intro: row.intro,
    buttonLabel: row.button_label,
    successMessage: row.success_message,
    fields: row.fields as LeadFormField[],
    theme: row.theme as LeadFormTheme,
    workspaceName: row.workspace_name,
    isDemo: row.is_demo,
    token: issueLeadFormToken(secret, publicKey),
  };
}
