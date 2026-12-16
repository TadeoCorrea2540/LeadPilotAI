import type { Tone } from "@/lib/email/tones";

/**
 * What the drafting model sees. Like qualification, no contact name, email
 * address or phone: the draft greets `{{first_name}}` and the app fills it in.
 */
export type DraftInput = {
  tone: Tone;
  lead: {
    jobTitle: string | null;
    companyName: string | null;
    message: string | null;
    budget: string | null;
    urgency: "unknown" | "low" | "medium" | "high";
  };
  company: {
    name: string;
    industry: string | null;
    sizeBand: string | null;
    location: string | null;
    description: string | null;
  } | null;
  research: { url: string; title: string | null; excerpt: string | null }[];
  /** Latest assessment (AI or override); derived from untrusted input, so treated as data. */
  assessment: {
    summary: string | null;
    nextAction: string | null;
    strengths: string[];
  } | null;
  /** What the sender sells, written by a workspace admin. Empty: don't describe the product. */
  offering: string;
};

/** Ids the model may cite for personalization. */
export function draftSourceIds(input: DraftInput): string[] {
  const ids = ["lead_form"];
  if (input.company) ids.push("company_record");
  input.research.forEach((_, i) => ids.push(`research_${i + 1}`));
  if (input.assessment) ids.push("assessment");
  if (input.offering.trim()) ids.push("offering");
  return ids;
}

/** Every text the draft may legitimately draw facts from (for validateDraft). */
export function draftContextTexts(input: DraftInput): string[] {
  const l = input.lead;
  const c = input.company;
  return [
    l.jobTitle,
    l.companyName,
    l.message,
    l.budget,
    c?.name,
    c?.industry,
    c?.sizeBand,
    c?.location,
    c?.description,
    ...input.research.flatMap((r) => [r.url, r.title, r.excerpt]),
    input.assessment?.summary,
    input.assessment?.nextAction,
    ...(input.assessment?.strengths ?? []),
    input.offering,
  ].filter((t): t is string => !!t && t.trim() !== "");
}
