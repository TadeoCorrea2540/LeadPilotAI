import { z } from "zod";
import {
  companyDomainFor,
  normalizeEmail,
  normalizeName,
  normalizeText,
} from "@/lib/leads/normalize";

const optionalText = (max: number, label: string) =>
  z
    .string()
    .max(max, `${label} must be at most ${max} characters.`)
    .optional()
    .transform((v) => normalizeText(v));

export const URGENCIES = ["unknown", "low", "medium", "high"] as const;

/** Manual lead form. Output is normalized and ready to store. */
export const leadInputSchema = z
  .object({
    fullName: z
      .string()
      .transform(normalizeName)
      .pipe(z.string().min(1, "Enter the lead's name.").max(200, "Use at most 200 characters.")),
    email: z
      .string()
      .transform(normalizeEmail)
      .pipe(z.email("Enter a valid email address.").max(320)),
    jobTitle: optionalText(200, "Job title"),
    phone: optionalText(40, "Phone"),
    companyName: optionalText(200, "Company name"),
    website: optionalText(2048, "Website"),
    message: optionalText(10_000, "Message"),
    budget: optionalText(500, "Budget"),
    urgency: z.enum(URGENCIES).default("unknown"),
  })
  .transform((v) => ({ ...v, companyDomain: companyDomainFor(v.email, v.website) }));

export type LeadInput = z.output<typeof leadInputSchema>;

export const noteSchema = z.object({
  body: z
    .string()
    .transform((v) => v.trim())
    .pipe(z.string().min(1, "Write a note first.").max(5000, "Use at most 5,000 characters.")),
});

export const overrideSchema = z.object({
  score: z.coerce
    .number({ error: "Enter a score." })
    .int("Use a whole number.")
    .min(0, "Use 0–100.")
    .max(100, "Use 0–100."),
  reason: z
    .string()
    .transform((v) => v.trim())
    .pipe(z.string().min(10, "Explain the override in at least 10 characters.").max(1000)),
});
