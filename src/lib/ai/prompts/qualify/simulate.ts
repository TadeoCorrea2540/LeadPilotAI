import type { QualificationOutput } from "./v1";
import type { QualifyInput } from "./input";

/**
 * Deterministic stand-in for the model, used in demo workspaces and when no
 * provider is configured. Simple keyword rules over the same inputs the model
 * sees; it cites only sources that exist and leaves unknowns unknown.
 */
const has = (text: string | null | undefined, words: RegExp) => !!text && words.test(text);

const INTENT =
  /\b(demo|pricing|price|quote|trial|buy|purchase|proposal|contract|this (month|quarter)|asap|urgent|switch(ing)? from)\b/i;
const NEED =
  /\b(manual|spreadsheet|slow|miss(ed|ing)?|follow[- ]?up|response time|pipeline|leads?|scale|automat\w*|crm)\b/i;
const SENIOR =
  /\b(ceo|cto|coo|cfo|cro|founder|owner|president|vp|vice president|head of|director|chief)\b/i;
const MANAGER = /\b(manager|lead|principal)\b/i;
const NO_BUDGET = /^(not|no|none|unknown|tbd|n\/a)\b/i;

export function simulateQualification(input: QualifyInput): QualificationOutput {
  const { lead, company, icp } = input;
  const ev = (fact: string, source = "lead_form") => ({ fact, source });

  // Profile fit
  const fitEvidence = [] as { fact: string; source: string }[];
  const fitUnknowns: string[] = [];
  let fit = 8;
  if (company?.industry) {
    const match = icp?.industries.some((i) => i.toLowerCase() === company.industry!.toLowerCase());
    fit += match ? 12 : 4;
    fitEvidence.push(
      ev(
        `Industry: ${company.industry}${match ? " (in target industries)" : ""}`,
        "company_record",
      ),
    );
  } else fitUnknowns.push("Company industry");
  if (company?.sizeBand) {
    const match = icp?.companySizes.includes(company.sizeBand);
    fit += match ? 8 : 3;
    fitEvidence.push(ev(`Company size band ${company.sizeBand}`, "company_record"));
  } else fitUnknowns.push("Company size");
  if (!company) fitUnknowns.push("No company record");

  // Purchase intent
  const intent = has(lead.message, INTENT);
  const urgencyBoost = lead.urgency === "high" ? 6 : lead.urgency === "medium" ? 3 : 0;
  const intentScore = (intent ? 15 : 6) + urgencyBoost;
  const intentEvidence = intent
    ? [ev("Message asks about buying steps (demo, pricing or timeline)")]
    : [];
  if (lead.urgency !== "unknown") intentEvidence.push(ev(`Stated urgency: ${lead.urgency}`));

  // Business need
  const need = has(lead.message, NEED);
  const needScore = need ? 16 : lead.message ? 9 : 3;
  const needEvidence = need ? [ev("Message describes a lead-handling or follow-up problem")] : [];

  // Budget
  const budgetStated = !!lead.budget && !NO_BUDGET.test(lead.budget);
  const budgetScore = budgetStated ? 11 : 3;

  // Authority
  const title = lead.jobTitle ?? "";
  const authScore = SENIOR.test(title) ? 9 : MANAGER.test(title) ? 6 : title ? 3 : 2;

  const unknownCount =
    (fitEvidence.length ? 0 : 1) +
    (intentEvidence.length ? 0 : 1) +
    (needEvidence.length ? 0 : 1) +
    (budgetStated ? 0 : 1) +
    (title ? 0 : 1);
  const confidence = unknownCount >= 3 ? "low" : unknownCount >= 1 ? "medium" : "high";

  const strengths = [
    ...(fitEvidence.some((e) => e.fact.includes("target"))
      ? ["Industry matches the target profile"]
      : []),
    ...(SENIOR.test(title) ? ["Contact appears to hold a decision-making role"] : []),
    ...(intent ? ["Message shows buying intent"] : []),
  ];
  const risks = [
    ...(budgetStated ? [] : ["No budget information"]),
    ...(!title || (!SENIOR.test(title) && !MANAGER.test(title))
      ? ["Contact may not have purchasing authority"]
      : []),
    ...(company ? [] : ["Company could not be identified"]),
  ];
  const missing = [
    ...(company?.sizeBand ? [] : ["Company size not confirmed"]),
    ...(budgetStated ? [] : ["Budget not provided"]),
    ...(lead.message ? [] : ["No message from the lead"]),
  ];

  return {
    profile_fit: { score: fit, evidence: fitEvidence, unknowns: fitUnknowns },
    purchase_intent: {
      score: intentScore,
      evidence: intentEvidence,
      unknowns: intentEvidence.length ? [] : ["Buying timeline"],
    },
    business_need: {
      score: needScore,
      evidence: needEvidence,
      unknowns: needEvidence.length ? [] : ["Specific problem to solve"],
    },
    budget_alignment: {
      score: budgetScore,
      evidence: budgetStated ? [ev(`Budget stated: ${lead.budget}`)] : [],
      unknowns: budgetStated ? [] : ["Budget"],
    },
    authority: {
      score: authScore,
      evidence: title ? [ev(`Job title: ${title}`)] : [],
      unknowns: title ? [] : ["Contact's role"],
    },
    confidence,
    summary: `Simulated assessment based on the lead form${company ? " and the company record" : ""}. ${
      intent ? "The message signals buying intent." : "Buying intent is not explicit."
    } ${budgetStated ? "A budget was stated." : "No budget was stated."}`,
    strengths,
    risks,
    missing_info: missing,
    next_action:
      intent && SENIOR.test(title)
        ? "Reply today with a short tailored note and propose a 30-minute call."
        : intent
          ? "Reply with a short overview and ask who else is involved in the decision."
          : "Ask a qualifying question about their timeline and current process.",
  };
}
