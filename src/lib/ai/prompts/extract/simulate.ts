import type { ExtractInput, ExtractionOutput } from "./v1";

/**
 * Deterministic stand-in for the model (demo, tests, no API key): keyword
 * rules for "is this an inquiry", a "— Name, Title, Company" signature, and
 * verbatim budget/phone patterns. Anything else stays null.
 */
const NOT_A_LEAD =
  /\b(unsubscribe|newsletter|out of (the )?office|automatic reply|auto-?reply|do not reply|no-?reply)\b/i;
const NOT_A_LEAD_SENDER = /^(news|newsletter|no-?reply|notifications?|mailer-daemon)@/i;
const INQUIRY =
  /\b(demo|pricing|price|quote|trial|interested|looking for|can (we|you)|do you (support|offer)|use (it|this)|start)\b/i;
const REPLY = /^\s*(re|fwd?):/i;

export function simulateExtraction(input: ExtractInput): ExtractionOutput {
  const all = `${input.subject ?? ""}\n${input.text}`;
  const signature = /^[—–-]\s*([^,\n]+),\s*([^,\n]+),\s*([^\n]+)$/m.exec(input.text);
  const notLead =
    NOT_A_LEAD.test(all) ||
    NOT_A_LEAD_SENDER.test(input.fromEmail) ||
    REPLY.test(input.subject ?? "");
  const inquiry = !notLead && INQUIRY.test(all);
  const urgency = /\b(asap|urgent|this week|this month)\b/i.test(all)
    ? "high"
    : /\b(this quarter|next quarter|next month)\b/i.test(all)
      ? "medium"
      : "unknown";
  return {
    is_sales_inquiry: inquiry,
    reason: inquiry
      ? "Asks about using or buying the product."
      : REPLY.test(input.subject ?? "")
        ? "A reply in an existing conversation, not a new inquiry."
        : "Not a sales inquiry (newsletter, notification or auto-reply).",
    full_name: signature?.[1]?.trim() ?? input.fromName,
    company_name: signature?.[3]?.trim() ?? null,
    job_title: signature?.[2]?.trim() ?? null,
    phone: /\+?\d[\d ()-]{6,}\d/.exec(input.text)?.[0] ?? null,
    budget: /\$[\d,]+(?:\s*(?:\/|per|a)\s*(?:month|year|mo|yr))?/i.exec(input.text)?.[0] ?? null,
    urgency,
  };
}
