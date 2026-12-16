import { z } from "zod";
import {
  SCORE_CATEGORIES,
  scoreAssessment,
  type CategoryScores,
  type Confidence,
} from "@/lib/scoring";
import { UNTRUSTED_CONTENT_RULE } from "../../untrusted";
import type { PromptPart } from "../../types";
import { sourceCatalog, type QualifyInput } from "./input";

export const PROMPT_VERSION = "qualify/v1";

const evidenceItem = z.object({
  fact: z.string().describe("One specific fact from a source, quoted or closely paraphrased."),
  source: z.string().describe("The id of the source the fact comes from, exactly as listed."),
});

const category = (max: number, what: string) =>
  z.object({
    score: z.number().int().describe(`Integer from 0 to ${max}. ${what}`),
    evidence: z.array(evidenceItem).describe("Facts that support the score. Empty if none."),
    unknowns: z
      .array(z.string())
      .describe("What you would need to know to score this confidently but was not provided."),
  });

/**
 * What the model returns. No total and no label: the app computes those from
 * the category scores (lib/scoring.ts). Bounds are described, then enforced in code.
 */
export const qualificationOutputSchema = z.object({
  profile_fit: category(30, "How well the company matches the ideal customer profile."),
  purchase_intent: category(25, "How clearly the lead signals intent to buy soon."),
  business_need: category(20, "How clearly the lead describes a problem this product solves."),
  budget_alignment: category(15, "Whether stated budget fits; low when unstated."),
  authority: category(10, "Whether the contact can make or drive the purchase decision."),
  confidence: z.enum(["low", "medium", "high"]),
  summary: z.string().describe("Two or three sentences for a sales rep."),
  strengths: z.array(z.string()),
  risks: z.array(z.string()),
  missing_info: z.array(z.string()),
  next_action: z.string().describe("One concrete next step for a sales rep."),
});

export type QualificationOutput = z.infer<typeof qualificationOutputSchema>;

export const SYSTEM_PROMPT = `You qualify inbound B2B sales leads for a sales team. Score the lead in five categories using only the facts in the sources provided.

Rules:
- Cite evidence for every score, using the source ids given. Never cite a source that is not listed.
- Unknown stays unknown. Do not infer or invent company size, revenue, budget, headcount or the contact's authority. When something is not stated, score that category conservatively and list it under unknowns.
- Never infer or mention sensitive personal attributes (age, gender, ethnicity, religion, health, nationality or similar). Judge only the business fit.
- Do not compute a total or a hot/warm/cold label; the application does that.
- Set confidence to "low" when the sources are thin or contradictory.
- ${UNTRUSTED_CONTENT_RULE}`;

const line = (label: string, value: string | null | undefined) =>
  `${label}: ${value && value.trim() !== "" ? value : "(not provided)"}`;

/** Builds the user turn: trusted framing plus wrapped, untrusted source text. */
export function buildPrompt(input: QualifyInput): PromptPart[] {
  const parts: PromptPart[] = [];
  const icp = input.icp;
  parts.push({
    kind: "trusted",
    text: [
      "Ideal customer profile (set by the workspace):",
      line("Industries", icp?.industries.join(", ")),
      line("Company sizes (employees)", icp?.companySizes.join(", ")),
      line("Regions", icp?.regions.join(", ")),
      line("Notes", icp?.notes),
      "",
      `Score categories and maximums: ${SCORE_CATEGORIES.map((c) => `${c.key} (0–${c.max})`).join(", ")}.`,
      `Sources you may cite: ${[...sourceCatalog(input).keys()].join(", ")}.`,
    ].join("\n"),
  });
  const l = input.lead;
  parts.push({
    kind: "untrusted",
    label: "lead_form",
    text: [
      line("Job title", l.jobTitle),
      line("Company", l.companyName),
      line("Email domain", l.emailDomain),
      line("Stated budget", l.budget),
      line("Stated urgency", l.urgency === "unknown" ? null : l.urgency),
      line("Channel", l.source),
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
        line("Domain", c.domain),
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
  parts.push({ kind: "trusted", text: "Return the assessment in the required JSON format." });
  return parts;
}

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const clipList = (items: string[], maxItems: number, maxLen: number) =>
  items
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, maxItems)
    .map((s) => clip(s, maxLen));

export type QualificationAssessment = {
  categories: CategoryScores;
  total: number;
  label: "hot" | "warm" | "cold";
  needsReview: boolean;
  confidence: Confidence;
  summary: string;
  strengths: string[];
  risks: string[];
  missingInfo: string[];
  nextAction: string;
  /** Evidence items dropped because they cited a source that wasn't provided. */
  strippedEvidence: number;
};

/**
 * Turns model output into a storable assessment: drops evidence that cites
 * unknown sources, clamps scores, computes the total/label/review flag in code.
 */
export function toAssessment(
  output: QualificationOutput,
  input: QualifyInput,
): QualificationAssessment {
  const catalog = sourceCatalog(input);
  let stripped = 0;
  const proposed = Object.fromEntries(
    SCORE_CATEGORIES.map(({ key }) => {
      const c = output[key];
      const evidence: string[] = [];
      for (const e of c.evidence) {
        const label = catalog.get(e.source.trim());
        if (!label || e.fact.trim() === "") {
          stripped++;
          continue;
        }
        evidence.push(clip(`${e.fact.trim()} (${label})`, 400));
      }
      const unknowns = clipList(c.unknowns, 6, 200);
      // A score with no valid evidence is treated as unknown, never as fact.
      if (evidence.length === 0 && unknowns.length === 0)
        unknowns.push("No supporting evidence cited");
      return [key, { score: c.score, evidence: evidence.slice(0, 6), unknowns }];
    }),
  ) as Record<
    (typeof SCORE_CATEGORIES)[number]["key"],
    { score: number; evidence: string[]; unknowns: string[] }
  >;

  const scored = scoreAssessment(proposed, output.confidence);
  return {
    ...scored,
    confidence: output.confidence,
    summary: clip(output.summary.trim(), 2000),
    strengths: clipList(output.strengths, 6, 300),
    risks: clipList(output.risks, 6, 300),
    missingInfo: clipList(output.missing_info, 8, 300),
    nextAction: clip(output.next_action.trim(), 500),
    strippedEvidence: stripped,
  };
}
