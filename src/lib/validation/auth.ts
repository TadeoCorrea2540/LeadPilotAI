import { TONES } from "@/lib/email/tones";
import { z } from "zod";

/** Mirrors supabase/config.jsonc: minimum_password_length 8, letters_digits. */
export const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters.")
  .max(72, "Use at most 72 characters.")
  .regex(/[A-Za-z]/, "Include at least one letter.")
  .regex(/\d/, "Include at least one number.");

export const emailSchema = z.email("Enter a valid email address.").trim().toLowerCase().max(320);

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password.").max(72),
});

export const signUpSchema = z.object({
  displayName: z.string().trim().min(1, "Enter your name.").max(120),
  email: emailSchema,
  password: passwordSchema,
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, {
    path: ["confirm"],
    message: "Passwords do not match.",
  });

export const workspaceNameSchema = z.object({
  name: z.string().trim().min(1, "Enter a workspace name.").max(80, "Use at most 80 characters."),
});

export const emailSettingsSchema = z.object({
  offering: z.string().trim().max(1000, "Use at most 1,000 characters."),
  defaultTone: z.enum(TONES, "Choose a tone."),
});

export type FormState = {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Partial<Record<string, string[]>>;
  values?: Record<string, string>;
};

export const initialFormState: FormState = { status: "idle" };

export function fieldErrorsOf(error: z.ZodError): FormState["fieldErrors"] {
  return z.flattenError(error).fieldErrors as FormState["fieldErrors"];
}

export const displayNameSchema = z.object({
  displayName: z.string().trim().min(1, "Enter your name.").max(120, "Use at most 120 characters."),
});
