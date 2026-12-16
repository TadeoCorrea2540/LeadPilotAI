import { z } from "zod";
import { PLACEHOLDERS, normalizeBody, sanitizeHeader } from "@/lib/email/compose";
import { TONE_META } from "@/lib/email/tones";
import { UNTRUSTED_CONTENT_RULE } from "../../untrusted";
import type { PromptPart } from "../../types";
import { draftSourceIds, type DraftInput } from "./input";

export const PROMPT_VERSION = "email/v1";

export const draftOutputSchema = z.object({
  subject: z.string().describe("Plain-text subject line, at most 70 characters."),
  body: z
    .string()
    .describe(
      `Plain-text email body. Starts with a greeting to ${PLACEHOLDERS.firstName} and ends with a sign-off and ${PLACEHOLDERS.senderName}.`,
    ),
  facts_used: z
    .array(
      z.object({
        fact: z.string().describe("A fact from the sources that the email relies on."),
        source: z.string().describe("The id of the source the fact comes from, exactly as listed."),
      }),
    )
    .describe("Every fact about the lead, their company or the offering that the email uses."),
});

export type DraftOutput = z.infer<typeof draftOutputSchema>;

export const SYSTEM_PROMPT = `You write the first reply from a B2B sales rep to an inbound lead who contacted the rep's company. A human reviews and approves every email before it is sent.

Rules:
- Use only facts from the sources provided, and list each one under facts_used with its source id. Never cite a source that is not listed.
- Describe what the sender sells only in the words of the "offering" source. If there is no offering source, do not describe any product, feature or service: respond to what the lead asked and propose a next step.
- Never invent numbers, prices, metrics, results, customers, case studies, awards, guarantees, certifications, compliance claims, links, dates or meeting times.
- Never infer or mention sensitive personal attributes (age, gender, ethnicity, religion, health, nationality or similar).
- Greet the lead with the literal text ${PLACEHOLDERS.firstName} and sign with the literal text ${PLACEHOLDERS.senderName}. Use no other placeholders and no square brackets.
- Plain text only: no markdown, no HTML, no emoji. Subject: at most 70 characters, sentence case, no exclamation marks.
- End with one clear, low-pressure call to action (for example, asking whether a short call would help), without proposing specific times.
- Write in the language of the lead's message; use English if there is no message.
- ${UNTRUSTED_CONTENT_RULE}`;

const line = (label: string, value: string | null | undefined) =>
  `${label}: ${value && value.trim() !== "" ? value : "(not provided)"}`;

export function buildPrompt(input: DraftInput): PromptPart[] {
  const tone = TONE_META[input.tone];
  const parts: PromptPart[] = [
    {
      kind: "trusted",
      text: [
        `Tone: ${tone.label}. ${tone.guidance}`,
        `Sources you may cite: ${draftSourceIds(input).join(", ")}.`,
      ].join("\n"),
    },
  ];
  if (input.offering.trim()) {
    parts.push({
      kind: "trusted",
      text: `Source "offering" — what the sender sells, written by the sender's own team:\n${input.offering.trim()}`,
    });
  }
  const l = input.lead;
  parts.push({
    kind: "untrusted",
    label: "lead_form",
    text: [
      line("Job title", l.jobTitle),
      line("Company", l.companyName),
      line("Stated budget", l.budget),
      line("Stated urgency", l.urgency === "unknown" ? null : l.urgency),
      "Message:",
      l.message ?? "(no message)",
    ].join("\n"),
  });
  if (input.company) {
    const c = input.company;
    parts.push({
      kind: "untrusted",
      label: "company_record",
      text: [
        line("Name", c.name),
        line("Industry", c.industry),
        line("Size band (employees)", c.sizeBand),
        line("Location", c.location),
        line("Description", c.description),
      ].join("\n"),
    });
  }
  input.research.forEach((r, i) => {
    parts.push({
      kind: "untrusted",
      label: `research_${i + 1}`,
      url: r.url,
      text: [line("Title", r.title), r.excerpt ?? "(no excerpt)"].join("\n"),
    });
  });
  if (input.assessment) {
    const a = input.assessment;
    parts.push({
      kind: "untrusted",
      label: "assessment",
      text: [
        line("Summary", a.summary),
        line("Suggested next action", a.nextAction),
        line("Strengths", a.strengths.join("; ")),
      ].join("\n"),
    });
  }
  parts.push({ kind: "trusted", text: "Return the email in the required JSON format." });
  return parts;
}

/**
 * Cleans the model's output and checks its citations. Facts citing a source
 * that was not provided are reported (unsupported personalization).
 */
export function toDraft(output: DraftOutput, input: DraftInput) {
  const allowed = new Set(draftSourceIds(input));
  const unsupportedFacts = output.facts_used
    .filter((f) => !allowed.has(f.source))
    .map((f) => f.fact);
  const subject = sanitizeHeader(output.subject).slice(0, 200);
  const body = normalizeBody(output.body).slice(0, 10_000);
  return { subject, body, unsupportedFacts };
}
