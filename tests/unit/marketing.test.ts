import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as content from "@/lib/marketing/content";
import {
  CAPABILITIES,
  INTEGRATIONS,
  NAV_LINKS,
  SECTION_IDS,
  WORKFLOW_STEPS,
  type BuildStatus,
} from "@/lib/marketing/content";
import { SAMPLE_ASSESSMENT, SAMPLE_BOARD, SAMPLE_LEADS, SAMPLE_RUN } from "@/lib/marketing/sample";
import { computeTotal, labelFor } from "@/lib/scoring";
import { workflowOf } from "@/lib/workflows/catalog";

const allCopy = JSON.stringify(content);

describe("landing copy is honest (spec §6)", () => {
  it("has no testimonials, client logos, adoption numbers, awards or compliance claims", () => {
    const banned = [
      /\d+\s*%/, // percentages ("3x faster", "40% more")
      /\d+\s*x\s+(faster|more)/i,
      /testimonial/i,
      /trusted by/i,
      /\bclients?\b/i,
      /award/i,
      /\b(SOC ?2|HIPAA|ISO ?27001|GDPR[- ]compliant)\b/i,
      /\b(thousands|millions|hundreds) of\b/i,
    ];
    for (const pattern of banned) expect(allCopy).not.toMatch(pattern);
  });

  it("says it is a portfolio project", () => {
    expect(content.PORTFOLIO_NOTE).toMatch(/portfolio project/);
    expect(content.FAQ[0]!.a).toMatch(/portfolio project/);
  });

  it("marks unbuilt features with a milestone that is not finished yet", () => {
    const tasks = readFileSync(join(process.cwd(), "TASKS.md"), "utf8");
    const statuses: BuildStatus[] = [
      ...CAPABILITIES.map((c) => c.status),
      ...WORKFLOW_STEPS.map((s) => s.status),
      ...INTEGRATIONS.map((i) => i.status),
    ];
    const pending = statuses.flatMap((s) =>
      s.state === "in_development" ? (s.milestone.match(/M\d+/g) ?? []) : [],
    );
    for (const m of pending) {
      const heading = tasks.split("\n").find((line) => line.startsWith(`### ${m}.`));
      expect(heading, `${m} exists in TASKS.md`).toBeDefined();
      // When a milestone ships (✅), flip its landing items to AVAILABLE.
      expect(heading, `${m} is done: update src/lib/marketing/content.ts`).not.toContain("✅");
    }
  });
});

describe("landing navigation", () => {
  it("every nav link targets a section id", () => {
    const ids = new Set<string>(Object.values(SECTION_IDS));
    for (const link of NAV_LINKS) expect(ids.has(link.href.slice(1))).toBe(true);
  });
});

describe("landing sample data goes through the real code", () => {
  it("the sample assessment total is computed by the scoring code", () => {
    const total = computeTotal(SAMPLE_ASSESSMENT.categories);
    expect(total).toBe(SAMPLE_LEADS[0]!.score);
    for (const [key, c] of Object.entries(SAMPLE_ASSESSMENT.categories)) {
      expect(c.score, key).toBeLessThanOrEqual(c.max);
    }
  });

  it("sample labels follow the thresholds", () => {
    for (const lead of SAMPLE_LEADS) expect(lead.label, lead.name).toBe(labelFor(lead.score));
  });

  it("sample companies are fictional", () => {
    expect(allCopy + JSON.stringify(SAMPLE_LEADS)).not.toMatch(/@(?![\w-]+\.example\b)[\w-]+\.\w+/);
  });

  it("the sample run uses the workflow catalog's steps, in order", () => {
    const workflow = workflowOf(SAMPLE_RUN.workflow);
    expect(workflow).toBeDefined();
    const ids = workflow!.nodes.map((n) => n.id);
    const indexes = SAMPLE_RUN.steps.map((s) => ids.indexOf(s.node));
    expect(indexes.every((i) => i >= 0)).toBe(true);
    expect([...indexes].sort((a, b) => a - b)).toEqual(indexes);
  });

  it("board cards sit in their lead's stage", () => {
    for (const col of SAMPLE_BOARD) for (const l of col.leads) expect(l.stage).toBe(col.stage);
  });
});
