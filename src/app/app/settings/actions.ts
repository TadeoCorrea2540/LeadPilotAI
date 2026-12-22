"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ACTIVE_WORKSPACE_COOKIE, requireMember, requireUser } from "@/lib/auth/session";
import { userMessage } from "@/lib/db/errors";
import {
  deleteAccountSchema,
  displayNameSchema,
  emailSettingsSchema,
  fieldErrorsOf,
  workspaceNameSchema,
} from "@/lib/validation/auth";
import type { FormState } from "@/lib/validation/form-state";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { WrongPasswordError, deleteAccount } from "@/services/account/delete";
import { updateDisplayName } from "@/services/workspace/profile";
import { renameWorkspace } from "@/services/workspace/workspaces";
import { updateEmailSettings } from "@/services/email/drafts";
import { revealLeadWebhookKey } from "@/services/ingestion/webhook-settings";
import { leadFormSettingsInput, leadFormSettingsSchema } from "@/lib/validation/lead-form";
import { idealCustomerInput, idealCustomerSchema } from "@/lib/validation/icp";
import { updateIdealCustomer } from "@/services/workspace/icp";
import { createLeadForm, rotateLeadFormKey, updateLeadForm } from "@/services/lead-forms/settings";

export async function updateProfileAction(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = displayNameSchema.safeParse(Object.fromEntries(formData));
  const values = { displayName: String(formData.get("displayName") ?? "") };
  if (!parsed.success) {
    return { status: "error", fieldErrors: fieldErrorsOf(parsed.error), values };
  }
  try {
    await updateDisplayName(await requireMember("viewer"), parsed.data.displayName);
  } catch (error) {
    return { status: "error", message: userMessage(error), values };
  }
  refresh();
  return { status: "success", message: "Profile saved.", values };
}

export async function deleteAccountAction(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = deleteAccountSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { status: "error", fieldErrors: fieldErrorsOf(parsed.error) };
  try {
    await deleteAccount(await requireUser(), parsed.data.password);
  } catch (error) {
    if (error instanceof WrongPasswordError)
      return { status: "error", fieldErrors: { password: [error.message] } };
    return { status: "error", message: userMessage(error) };
  }
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: "local" });
  (await cookies()).delete(ACTIVE_WORKSPACE_COOKIE);
  redirect("/sign-in?account=deleted");
}

export async function renameWorkspaceAction(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = workspaceNameSchema.safeParse(Object.fromEntries(formData));
  const values = { name: String(formData.get("name") ?? "") };
  if (!parsed.success) {
    return { status: "error", fieldErrors: fieldErrorsOf(parsed.error), values };
  }
  try {
    await renameWorkspace(await requireMember("workspace.manage"), parsed.data.name);
  } catch (error) {
    return { status: "error", message: userMessage(error), values };
  }
  refresh();
  return { status: "success", message: "Workspace renamed.", values };
}

export async function updateEmailSettingsAction(
  _: FormState,
  formData: FormData,
): Promise<FormState> {
  const values = {
    offering: String(formData.get("offering") ?? ""),
    defaultTone: String(formData.get("defaultTone") ?? ""),
  };
  const parsed = emailSettingsSchema.safeParse(values);
  if (!parsed.success) {
    return { status: "error", fieldErrors: fieldErrorsOf(parsed.error), values };
  }
  try {
    await updateEmailSettings(await requireMember("workspace.manage"), parsed.data);
  } catch (error) {
    return { status: "error", message: userMessage(error), values };
  }
  refresh();
  return { status: "success", message: "Email settings saved.", values };
}

export async function revealLeadWebhookKeyAction(): Promise<
  { status: "success"; key: string } | { status: "error"; message: string }
> {
  try {
    return { status: "success", key: await revealLeadWebhookKey(await requireMember("viewer")) };
  } catch (error) {
    return { status: "error", message: userMessage(error) };
  }
}

type SimpleResult = { status: "success"; message: string } | { status: "error"; message: string };

export async function createLeadFormAction(): Promise<SimpleResult> {
  try {
    await createLeadForm(await requireMember("workspace.manage"));
  } catch (error) {
    return { status: "error", message: userMessage(error) };
  }
  refresh();
  return { status: "success", message: "Website form created." };
}

export async function updateLeadFormAction(_: FormState, formData: FormData): Promise<FormState> {
  const input = leadFormSettingsInput(formData);
  const values = {
    title: input.title,
    intro: input.intro,
    buttonLabel: input.buttonLabel,
    successMessage: input.successMessage,
  };
  const parsed = leadFormSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return { status: "error", fieldErrors: fieldErrorsOf(parsed.error), values };
  }
  try {
    await updateLeadForm(await requireMember("workspace.manage"), parsed.data);
  } catch (error) {
    return { status: "error", message: userMessage(error), values };
  }
  refresh();
  return { status: "success", message: "Website form saved.", values };
}

export async function rotateLeadFormKeyAction(): Promise<SimpleResult> {
  try {
    await rotateLeadFormKey(await requireMember("workspace.manage"));
  } catch (error) {
    return { status: "error", message: userMessage(error) };
  }
  refresh();
  return {
    status: "success",
    message: "New address created. Paste the new code on your site.",
  };
}

export async function updateIdealCustomerAction(
  _: FormState,
  formData: FormData,
): Promise<FormState> {
  const input = idealCustomerInput(formData);
  const values = { industries: input.industries, regions: input.regions, notes: input.notes };
  const parsed = idealCustomerSchema.safeParse(input);
  if (!parsed.success) {
    return { status: "error", fieldErrors: fieldErrorsOf(parsed.error), values };
  }
  try {
    await updateIdealCustomer(await requireMember("workspace.manage"), parsed.data);
  } catch (error) {
    return { status: "error", message: userMessage(error), values };
  }
  refresh();
  return {
    status: "success",
    message:
      "Ideal customer saved. New qualifications use it; re-qualify a lead to update its score.",
    values: {
      industries: parsed.data.industries.join(", "),
      regions: parsed.data.regions.join(", "),
      notes: parsed.data.notes,
    },
  };
}
