import { describe, expect, it } from "vitest";
import {
  HOT_THRESHOLD,
  SCORE_CATEGORIES,
  WARM_THRESHOLD,
  clampScore,
  labelFor,
  needsReview,
  scoreAssessment,
  type CategoryScores,
} from "@/lib/scoring";

const proposal = (scores: number[], withEvidence = true) =>
  Object.fromEntries(
    SCORE_CATEGORIES.map(({ key }, i) => [
      key,
      {
        score: scores[i] ?? 0,
        evidence: withEvidence ? ["fact"] : [],
        unknowns: withEvidence ? [] : ["?"],
      },
    ]),
  ) as Parameters<typeof scoreAssessment>[0];

describe("weights", () => {
  it("sum to 100 in the fixed order the database enforces", () => {
    expect(SCORE_CATEGORIES.map((c) => [c.key, c.max])).toEqual([
      ["profile_fit", 30],
      ["purchase_intent", 25],
      ["business_need", 20],
      ["budget_alignment", 15],
      ["authority", 10],
    ]);
    expect(SCORE_CATEGORIES.reduce((s, c) => s + c.max, 0)).toBe(100);
  });
});

describe("labelFor", () => {
  it.each([
    [100, "hot"],
    [HOT_THRESHOLD, "hot"],
    [HOT_THRESHOLD - 1, "warm"],
    [WARM_THRESHOLD, "warm"],
    [WARM_THRESHOLD - 1, "cold"],
    [0, "cold"],
  ])("%i → %s", (score, label) => {
    expect(labelFor(score)).toBe(label);
  });
});

describe("clampScore", () => {
  it("bounds, rounds and rejects non-numbers", () => {
    expect(clampScore(35, 30)).toBe(30);
    expect(clampScore(-4, 30)).toBe(0);
    expect(clampScore(12.6, 30)).toBe(13);
    expect(clampScore(Number.NaN, 30)).toBe(0);
    expect(clampScore(Number.POSITIVE_INFINITY, 30)).toBe(0);
  });
});

describe("scoreAssessment", () => {
  it("computes the total in code from clamped category scores", () => {
    // The model over-scores profile_fit (40 > 30) and authority (99 > 10).
    const result = scoreAssessment(proposal([40, 20, 15, 10, 99]), "high");
    expect(result.categories.profile_fit.score).toBe(30);
    expect(result.categories.authority.score).toBe(10);
    expect(result.total).toBe(30 + 20 + 15 + 10 + 10);
    expect(result.label).toBe("hot");
    expect(result.categories.budget_alignment.max).toBe(15);
  });

  it("labels warm and cold at the thresholds", () => {
    expect(scoreAssessment(proposal([20, 15, 15, 5, 5]), "high")).toMatchObject({
      total: 60,
      label: "warm",
    });
    expect(scoreAssessment(proposal([20, 15, 15, 5, 4]), "high")).toMatchObject({
      total: 59,
      label: "cold",
    });
  });
});

describe("needsReview", () => {
  const cats = (unknownCount: number) =>
    Object.fromEntries(
      SCORE_CATEGORIES.map(({ key, max }, i) => [
        key,
        i < unknownCount
          ? { score: 0, max, evidence: [], unknowns: ["not stated"] }
          : { score: max, max, evidence: ["fact"], unknowns: [] },
      ]),
    ) as unknown as CategoryScores;

  it("requires review on low confidence, whatever the score", () => {
    expect(needsReview("low", cats(0))).toBe(true);
  });
  it("requires review when two or more categories are mostly unknown", () => {
    expect(needsReview("high", cats(1))).toBe(false);
    expect(needsReview("high", cats(2))).toBe(true);
  });
  it("is part of the scored result", () => {
    expect(scoreAssessment(proposal([30, 25, 20, 15, 10], false), "high").needsReview).toBe(true);
  });
});
