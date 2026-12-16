/**
 * Lead scoring rules. The model proposes per-category scores with evidence;
 * this module decides the total, the label and whether a human must review.
 * The database enforces the same weights and thresholds (record_assessment).
 */

export const SCORE_CATEGORIES = [
  { key: "profile_fit", label: "Profile fit", max: 30 },
  { key: "purchase_intent", label: "Purchase intent", max: 25 },
  { key: "business_need", label: "Business need", max: 20 },
  { key: "budget_alignment", label: "Budget alignment", max: 15 },
  { key: "authority", label: "Decision authority", max: 10 },
] as const;

export type ScoreCategoryKey = (typeof SCORE_CATEGORIES)[number]["key"];
export type QualificationLabel = "hot" | "warm" | "cold";
export type Confidence = "low" | "medium" | "high";

export const HOT_THRESHOLD = 80;
export const WARM_THRESHOLD = 60;

export type CategoryScore = {
  score: number;
  max: number;
  evidence: string[];
  unknowns: string[];
};

export type CategoryScores = Record<ScoreCategoryKey, CategoryScore>;

export function labelFor(total: number): QualificationLabel {
  if (total >= HOT_THRESHOLD) return "hot";
  if (total >= WARM_THRESHOLD) return "warm";
  return "cold";
}

/** Clamps a proposed score to 0..max and rounds it to an integer. */
export function clampScore(score: number, max: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.min(max, Math.max(0, Math.round(score)));
}

export function computeTotal(categories: CategoryScores): number {
  return SCORE_CATEGORIES.reduce((sum, { key }) => sum + categories[key].score, 0);
}

/** A category is "mostly unknown" when the model had no evidence but listed unknowns. */
export function isMostlyUnknown(category: CategoryScore): boolean {
  return category.evidence.length === 0 && category.unknowns.length > 0;
}

/**
 * Human review is required when the model is unsure or too much is unknown,
 * regardless of how high the score is.
 */
export function needsReview(confidence: Confidence, categories: CategoryScores): boolean {
  if (confidence === "low") return true;
  const unknown = SCORE_CATEGORIES.filter(({ key }) => isMostlyUnknown(categories[key])).length;
  return unknown >= 2;
}

export type ScoredAssessment = {
  categories: CategoryScores;
  total: number;
  label: QualificationLabel;
  needsReview: boolean;
};

/**
 * Turns proposed category scores into a final assessment: scores are clamped
 * to their weights, the total is summed here, the label follows the thresholds.
 */
export function scoreAssessment(
  proposed: Record<ScoreCategoryKey, { score: number; evidence: string[]; unknowns: string[] }>,
  confidence: Confidence,
): ScoredAssessment {
  const categories = Object.fromEntries(
    SCORE_CATEGORIES.map(({ key, max }) => {
      const p = proposed[key];
      return [
        key,
        { score: clampScore(p.score, max), max, evidence: p.evidence, unknowns: p.unknowns },
      ];
    }),
  ) as CategoryScores;
  const total = computeTotal(categories);
  return {
    categories,
    total,
    label: labelFor(total),
    needsReview: needsReview(confidence, categories),
  };
}
