import { SYSTEM_PROMPT as V1_SYSTEM_PROMPT } from "./v1";

/**
 * v2 (first check against live Claude): the output contract, the user turn and
 * the scoring code are v1's; only the evidence rules changed. v1 sometimes cited
 * the company's own marketing as the lead's need, and "not provided" as a fact.
 */
export { buildPrompt, qualificationOutputSchema, toAssessment } from "./v1";
export type { QualificationAssessment, QualificationOutput } from "./v1";

export const PROMPT_VERSION = "qualify/v2";

export const SYSTEM_PROMPT = `${V1_SYSTEM_PROMPT}
- Evidence must be a stated fact that bears on that category. What a company says it does for its own customers is not a problem the lead has: never cite it for business_need. Something that is missing or not provided is an unknown, not evidence.`;
