/**
 * Shapes of the JSON each tool returns to the model. Ids are included so the
 * model can chain calls; it is told to refer to leads by name, not id.
 */

export type LeadSummary = {
  id: string;
  name: string;
  title: string | null;
  company: string | null;
  label: string;
  score: number | null;
  /** The latest score came from the simulated AI provider. */
  score_simulated: boolean;
  score_overridden: boolean;
  stage: string;
  next_action: string | null;
  received_at: string;
  last_activity_at: string;
};

export type ListLeadsData = { total: number; returned: number; leads: LeadSummary[] };

export type CategoryData = {
  key: string;
  label: string;
  score: number;
  max: number;
  evidence: string[];
  unknowns: string[];
};

export type AssessmentData = {
  lead: { id: string; name: string; company: string | null; label: string; score: number | null };
  assessment: null | {
    kind: "ai" | "override";
    total_score: number;
    label: "hot" | "warm" | "cold";
    needs_review: boolean;
    confidence: string | null;
    categories: CategoryData[];
    summary: string | null;
    strengths: string[];
    risks: string[];
    missing_info: string[];
    next_action: string | null;
    override_reason: string | null;
    is_simulated: boolean;
    model: string | null;
    created_at: string;
  };
  /** When the latest assessment is a manual override: the AI assessment it replaced. */
  ai_assessment_before_override: null | { total_score: number; label: string; created_at: string };
};

export type LeadData = {
  id: string;
  name: string;
  title: string | null;
  source: string;
  stage: string;
  label: string;
  score: number | null;
  budget: string | null;
  urgency: string;
  received_at: string;
  last_activity_at: string;
  company: null | {
    name: string;
    domain: string | null;
    industry: string | null;
    size: string | null;
    location: string | null;
  };
  stage_history: { from: string | null; to: string; at: string }[];
  notes_count: number;
  drafts: { subject: string; status: string; created_at: string }[];
  research: null | { status: string; is_simulated: boolean; created_at: string };
};

export type PipelineStatsData = {
  period_days: number | null;
  open_leads: number;
  by_stage: Record<string, number>;
  by_label: Record<string, number>;
  average_score: number | null;
  scored_leads: number;
  simulated_scores: number;
  needs_review: number;
  drafts_pending_approval: number;
  truncated: boolean;
};

export type QueuedData = {
  lead: { id: string; name: string };
  job_id: string;
  status: "queued" | "already_queued";
  note: string;
};
