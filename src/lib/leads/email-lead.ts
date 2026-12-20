import type { ExtractionOutput } from "@/lib/ai/prompts/extract/v1";
import { companyDomainFor, normalizeEmail } from "./normalize";

export type InboundMessage = {
  fromEmail: string | null;
  fromName: string | null;
  subject: string | null;
  text: string;
};

/** Lead fields as `create_imported_lead` takes them. */
export type ImportedLead = {
  full_name: string;
  email: string;
  company_name: string | null;
  company_domain: string | null;
  job_title: string | null;
  phone: string | null;
  message: string | null;
  budget: string | null;
  urgency: "unknown" | "low" | "medium" | "high";
};

export type EmailLeadResult =
  | { kind: "lead"; lead: ImportedLead; dropped: string[] }
  | { kind: "not_a_lead"; reason: string }
  | { kind: "failed"; reason: string };

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const squash = (s: string) => s.toLowerCase().replace(/\s+/g, " ");

/**
 * Turns an extraction into lead fields. The address comes from the From
 * header, never the model; any extracted value that doesn't appear in the
 * message is dropped (unknown stays unknown), and the lead's message is the
 * email itself, not a summary.
 */
export function toLeadFromEmail(message: InboundMessage, out: ExtractionOutput): EmailLeadResult {
  const email = message.fromEmail ? normalizeEmail(message.fromEmail) : null;
  if (!email || !EMAIL.test(email) || email.length > 320)
    return { kind: "failed", reason: "The message has no usable sender address." };
  if (!out.is_sales_inquiry)
    return { kind: "not_a_lead", reason: out.reason.slice(0, 300) || "Not a sales inquiry." };

  const haystack = squash(`${message.fromName ?? ""}\n${message.subject ?? ""}\n${message.text}`);
  const dropped: string[] = [];
  const keep = (field: string, value: string | null, max: number) => {
    const v = value?.trim();
    if (!v) return null;
    if (v.length > max || !haystack.includes(squash(v))) {
      dropped.push(field);
      return null;
    }
    return v;
  };

  const fallbackName = message.fromName?.trim() || email.split("@")[0]!;
  const fullName = keep("full_name", out.full_name, 200) ?? fallbackName.slice(0, 200);
  const body = [message.subject ? `Subject: ${message.subject}` : null, message.text]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 10_000);

  return {
    kind: "lead",
    dropped,
    lead: {
      full_name: fullName,
      email,
      company_name: keep("company_name", out.company_name, 200),
      company_domain: companyDomainFor(email),
      job_title: keep("job_title", out.job_title, 200),
      phone: keep("phone", out.phone, 40),
      message: body || null,
      budget: keep("budget", out.budget, 500),
      urgency: out.urgency,
    },
  };
}
