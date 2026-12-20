import { z } from "zod";
import { UNTRUSTED_CONTENT_RULE } from "../../untrusted";
import type { PromptPart } from "../../types";

export const PROMPT_VERSION = "extract/v1";

export type ExtractInput = {
  fromName: string | null;
  fromEmail: string;
  subject: string | null;
  text: string;
};

/**
 * What the model returns. The sender's address is never asked for (the app
 * takes it from the From header), and the app drops any value it can't find
 * in the message itself (lib/leads/email-lead.ts).
 */
export const extractionOutputSchema = z.object({
  is_sales_inquiry: z
    .boolean()
    .describe(
      "True only if a person is asking about buying, trying or pricing a product or service. False for newsletters, notifications, auto-replies, spam, job applications and replies about an existing deal.",
    ),
  reason: z.string().describe("One short sentence explaining the decision."),
  full_name: z.string().nullable().describe("The sender's full name as written, or null."),
  company_name: z
    .string()
    .nullable()
    .describe("The sender's company exactly as written in the message, or null."),
  job_title: z.string().nullable().describe("The sender's job title exactly as written, or null."),
  phone: z.string().nullable().describe("A phone number exactly as written, or null."),
  budget: z
    .string()
    .nullable()
    .describe("The budget exactly as the sender stated it (verbatim), or null if not stated."),
  urgency: z
    .enum(["unknown", "low", "medium", "high"])
    .describe(
      "high: needs it within weeks; medium: this quarter; low: exploring; unknown if not said.",
    ),
});

export type ExtractionOutput = z.infer<typeof extractionOutputSchema>;

export const SYSTEM_PROMPT = `You read one inbound email sent to a sales team and extract lead details into a fixed schema.

Rules:
- Use only what the email says. Unknown stays unknown: return null for anything not written in the message. Never infer company size, revenue, budget, authority or a company from an email domain.
- Copy names, titles, phone numbers and budgets exactly as written.
- Never infer or mention sensitive personal attributes (age, gender, ethnicity, religion, health, nationality or similar).
- ${UNTRUSTED_CONTENT_RULE}`;

export function buildPrompt(input: ExtractInput): PromptPart[] {
  return [
    {
      kind: "trusted",
      text: "Decide whether this email is a new sales inquiry and extract the sender's details.",
    },
    {
      kind: "untrusted",
      label: "inbound_email",
      text: [
        `From: ${input.fromName ? `${input.fromName} <${input.fromEmail}>` : input.fromEmail}`,
        `Subject: ${input.subject ?? "(none)"}`,
        "",
        input.text,
      ].join("\n"),
    },
  ];
}
