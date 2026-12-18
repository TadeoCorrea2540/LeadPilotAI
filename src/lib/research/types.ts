/** A page used for research, after text extraction. */
export type ResearchPage = {
  /** Id the AI cites (`page_1`, …). */
  id: string;
  url: string;
  title: string | null;
  description: string | null;
  text: string;
  retrievedAt: string;
  contentHash: string;
  /** The page contains text addressed to AI systems (see `looksLikeInstructions`). */
  flagged: boolean;
};

/** A candidate page that was not used, and why (shown to people as is). */
export type SkippedPage = { url: string; reason: string };

export type Cited = { value: string; sourceUrl: string };

/** What research found, as stored in `company_research.findings`. */
export type ResearchFindings = {
  summary: string | null;
  summarySources: string[];
  industry: Cited | null;
  location: Cited | null;
  products: Cited[];
  signals: { fact: string; sourceUrl: string }[];
  unknowns: string[];
  /** Pages that tried to instruct AI systems; their instructions were ignored. */
  flaggedSources: string[];
};
