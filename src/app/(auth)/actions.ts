"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env/public";
import { safeNextPath } from "@/lib/auth/redirects";
import {
  fieldErrorsOf,
  forgotPasswordSchema,
  resetPasswordSchema,
  signInSchema,
  signUpSchema,
} from "@/lib/validation/auth";
import type { FormState } from "@/lib/validation/form-state";
import { logger } from "@/lib/logger";
import { serverEnv } from "@/lib/env/server";
import { clientIpFromHeaders } from "@/lib/security/client-ip";
import { allowPublicForm, type AuthForm } from "@/lib/security/rate-limit";

const GENERIC_ERROR = "Something went wrong. Please try again.";
const SIGN_UPS_CLOSED =
  "New accounts aren't open on this site yet. You can try everything in the demo, no account needed.";
const NO_EMAIL_NOW =
  "We can't send confirmation emails right now, so no account was created. You can try everything in the demo, no account needed.";
const TOO_MANY = "Too many attempts from your network. Wait a while and try again.";

/** Per-IP budget for the public auth forms (checked after validation, before Supabase). */
async function allowed(form: AuthForm): Promise<boolean> {
  const ip = clientIpFromHeaders(await headers());
  return allowPublicForm(form, ip, serverEnv().AUTH_ATTEMPTS_PER_IP_PER_HOUR);
}

function confirmUrl(next: string): string {
  return `${publicEnv.NEXT_PUBLIC_SITE_URL}/auth/confirm?next=${encodeURIComponent(next)}`;
}

export async function signInAction(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = signInSchema.safeParse(Object.fromEntries(formData));
  const email = String(formData.get("email") ?? "");
  if (!parsed.success) {
    return { status: "error", fieldErrors: fieldErrorsOf(parsed.error), values: { email } };
  }
  if (!(await allowed("sign-in"))) return { status: "error", message: TOO_MANY, values: { email } };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    // Same message for unknown email and wrong password (no account enumeration).
    const message =
      error.code === "email_not_confirmed"
        ? "Confirm your email address first — check your inbox for the link."
        : error.status === 429
          ? "Too many attempts. Wait a minute and try again."
          : "Email or password is incorrect.";
    return { status: "error", message, values: { email } };
  }
  redirect(safeNextPath(String(formData.get("next") ?? "")));
}

export async function signUpAction(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = signUpSchema.safeParse(Object.fromEntries(formData));
  const values = {
    email: String(formData.get("email") ?? ""),
    displayName: String(formData.get("displayName") ?? ""),
  };
  if (!parsed.success) {
    return { status: "error", fieldErrors: fieldErrorsOf(parsed.error), values };
  }
  if (!(await allowed("sign-up"))) return { status: "error", message: TOO_MANY, values };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { display_name: parsed.data.displayName },
      emailRedirectTo: confirmUrl("/onboarding"),
    },
  });
  if (error) {
    if (error.code === "weak_password") {
      return { status: "error", fieldErrors: { password: [error.message] }, values };
    }
    if (error.code === "user_already_exists" || error.code === "email_exists") {
      return {
        status: "error",
        message: "An account with this email may already exist. Try signing in instead.",
        values,
      };
    }
    logger.warn("auth.sign_up_failed", { code: error.code, status: error.status });
    if (error.code === "email_address_invalid") {
      return {
        status: "error",
        fieldErrors: { email: ["This address can't receive email. Check it for typos."] },
        values,
      };
    }
    // Supabase's built-in sender only writes to the project's team: no SMTP provider yet.
    if (error.code === "email_address_not_authorized") {
      return { status: "error", message: SIGN_UPS_CLOSED, values };
    }
    // A few messages an hour without a provider, so this can come before the error above.
    if (error.code === "over_email_send_rate_limit") {
      return { status: "error", message: NO_EMAIL_NOW, values };
    }
    return { status: "error", message: GENERIC_ERROR, values };
  }
  if (data.session) redirect("/onboarding");
  return {
    status: "success",
    message: `We sent a confirmation link to ${parsed.data.email}. Open it to finish creating your account.`,
  };
}

export async function forgotPasswordAction(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = forgotPasswordSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return {
      status: "error",
      fieldErrors: fieldErrorsOf(parsed.error),
      values: { email: String(formData.get("email") ?? "") },
    };
  }
  if (!(await allowed("password-reset"))) {
    return { status: "error", message: TOO_MANY, values: { email: parsed.data.email } };
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: confirmUrl("/reset-password"),
  });
  if (error && error.status === 429) {
    return { status: "error", message: "Too many requests. Wait a minute and try again." };
  }
  if (error) logger.warn("auth.reset_request_failed", { code: error.code, status: error.status });
  // Same answer whether or not the account exists.
  return {
    status: "success",
    message: "If an account exists for that email, a reset link is on its way.",
  };
}

export async function resetPasswordAction(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = resetPasswordSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { status: "error", fieldErrors: fieldErrorsOf(parsed.error) };
  const supabase = await createSupabaseServerClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return { status: "error", message: "Your reset link has expired. Request a new one." };
  }
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    if (error.code === "same_password") {
      return {
        status: "error",
        fieldErrors: { password: ["Choose a password you haven't used before."] },
      };
    }
    if (error.code === "weak_password") {
      return { status: "error", fieldErrors: { password: [error.message] } };
    }
    logger.warn("auth.password_update_failed", { code: error.code, status: error.status });
    return { status: "error", message: GENERIC_ERROR };
  }
  redirect("/app");
}

export async function signOutAction(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/sign-in");
}
