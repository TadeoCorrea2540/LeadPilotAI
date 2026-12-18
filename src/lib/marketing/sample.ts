/**
 * Fictional sample data for the landing page previews. People and companies
 * are invented (`.example` domains, like the demo seed); totals and labels go
 * through the same scoring code as real assessments (checked by a unit test).
 */
import type { CategoryScores, QualificationLabel } from "@/lib/scoring";
import type { PipelineStage } from "@/lib/pipeline/stages";

export type SampleLead = {
  name: string;
  company: string;
  score: number;
  label: QualificationLabel;
  stage: PipelineStage;
};

export const SAMPLE_LEADS: readonly SampleLead[] = [
  { name: "Priya Raman", company: "Lumen Analytics", score: 84, label: "hot", stage: "qualified" },
  {
    name: "Tomás Ibarra",
    company: "Northwind Freight",
    score: 71,
    label: "warm",
    stage: "contacted",
  },
  { name: "Grace Okafor", company: "Bright Harbor Dental", score: 66, label: "warm", stage: "new" },
  {
    name: "Daniel Weiss",
    company: "Copperline Studio",
    score: 42,
    label: "cold",
    stage: "researching",
  },
  { name: "Aiko Tanaka", company: "Fernway Travel", score: 58, label: "cold", stage: "new" },
];

export const SAMPLE_KPIS = [
  { label: "Leads", value: "48" },
  { label: "Qualified", value: "21" },
  { label: "Avg. score", value: "63.4" },
  { label: "Meetings", value: "7" },
] as const;

/** The assessment shown for the first sample lead. */
export const SAMPLE_ASSESSMENT: { categories: CategoryScores; confidence: "high" } = {
  confidence: "high",
  categories: {
    profile_fit: {
      score: 26,
      max: 30,
      evidence: ["B2B analytics company with a 12-person sales team, inside the target profile"],
      unknowns: [],
    },
    purchase_intent: {
      score: 22,
      max: 25,
      evidence: ["Asked for pricing and a call this month"],
      unknowns: [],
    },
    business_need: {
      score: 17,
      max: 20,
      evidence: ["Says inbound demo requests wait two days for a first reply"],
      unknowns: [],
    },
    budget_alignment: {
      score: 11,
      max: 15,
      evidence: ["Mentions a tooling budget approved for Q1"],
      unknowns: ["Budget size not stated"],
    },
    authority: {
      score: 8,
      max: 10,
      evidence: ["Signs as Head of Revenue Operations"],
      unknowns: [],
    },
  },
};

export const SAMPLE_EMAIL = {
  to: "priya@lumen-analytics.example",
  subject: "Faster replies for Lumen's demo requests",
  tone: "Consultative",
  body: [
    "Hi Priya,",
    "You mentioned that demo requests wait about two days for a first reply. LeadPilot scores each request as it arrives and prepares a draft like this one for your team to approve.",
    "Would a 20-minute call on Thursday work to walk through it with your own lead examples?",
  ],
  checks: [
    "Every claim traces back to the lead's message",
    "No figures without a source",
    "No unfilled placeholders",
  ],
} as const;

/** A sample run of workflow B; step ids are the catalog's node ids (unit-tested). */
export const SAMPLE_RUN = {
  workflow: "research_qualification",
  steps: [
    { node: "load_lead", ms: 42 },
    { node: "company_research", ms: 38 },
    { node: "ai_qualification", ms: 2140 },
    { node: "compute_score", ms: 3 },
    { node: "save_assessment", ms: 61 },
  ],
} as const;

export const SAMPLE_BOARD: readonly { stage: PipelineStage; leads: readonly SampleLead[] }[] = [
  { stage: "new", leads: [SAMPLE_LEADS[2]!] },
  { stage: "researching", leads: [SAMPLE_LEADS[3]!] },
  { stage: "qualified", leads: [SAMPLE_LEADS[0]!] },
  { stage: "contacted", leads: [SAMPLE_LEADS[1]!] },
];
