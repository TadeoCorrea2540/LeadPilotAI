import { PLACEHOLDERS } from "@/lib/email/compose";
import type { Tone } from "@/lib/email/tones";
import type { DraftInput } from "./input";
import type { DraftOutput } from "./v1";

const firstSentence = (text: string | null | undefined, max = 140) => {
  const s = (text ?? "").replace(/\s+/g, " ").trim();
  if (!s) return null;
  const end = s.search(/[.!?](\s|$)/);
  const sentence = end === -1 ? s : s.slice(0, end + 1);
  return sentence.length > max ? `${sentence.slice(0, max - 1)}…` : sentence;
};

const OPENERS: Record<Tone, string> = {
  professional: "Thank you for contacting us.",
  friendly: "Thanks so much for getting in touch!",
  concise: "Thanks for reaching out.",
  consultative: "Thank you for reaching out and for the context you shared.",
};

const CLOSERS: Record<Tone, string> = {
  professional: "Would you be open to a short call to discuss your requirements in more detail?",
  friendly: "Would a quick call help? Happy to work around your schedule.",
  concise: "Open to a short call?",
  consultative:
    "How are you handling this today, and what would a good outcome look like for your team? If it helps, we could walk through it together on a short call.",
};

const SIGNOFF: Record<Tone, string> = {
  professional: "Kind regards",
  friendly: "Cheers",
  concise: "Best",
  consultative: "Best regards",
};

/**
 * Deterministic draft for demos, tests and workspaces without an AI key.
 * Uses only the inputs (lead message, offering) so it passes validation.
 */
export function simulateDraft(input: DraftInput): DraftOutput {
  const quote = firstSentence(input.lead.message);
  const offering = firstSentence(input.offering, 220);
  const company = input.lead.companyName ?? input.company?.name ?? null;
  const facts: DraftOutput["facts_used"] = [];
  if (quote) facts.push({ fact: quote, source: "lead_form" });
  if (offering) facts.push({ fact: offering, source: "offering" });

  const paragraphs = [
    `Hi ${PLACEHOLDERS.firstName},`,
    [OPENERS[input.tone], quote ? `You mentioned: "${quote}"` : null].filter(Boolean).join(" "),
  ];
  if (offering && input.tone !== "concise") paragraphs.push(`A little about us: ${offering}`);
  paragraphs.push(CLOSERS[input.tone]);
  paragraphs.push(`${SIGNOFF[input.tone]},\n${PLACEHOLDERS.senderName}`);

  const subject = company
    ? `Re: your inquiry — next steps for ${company}`
    : "Re: your inquiry — next steps";
  return { subject: subject.slice(0, 70), body: paragraphs.join("\n\n"), facts_used: facts };
}
