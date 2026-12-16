/**
 * What qualification sees about a lead. Deliberately minimal: no name, email
 * address or phone — only what bears on fit (data minimization).
 */
export type QualifyInput = {
  lead: {
    jobTitle: string | null;
    companyName: string | null;
    emailDomain: string | null;
    message: string | null;
    budget: string | null;
    urgency: "unknown" | "low" | "medium" | "high";
    source: string;
  };
  company: {
    name: string;
    domain: string | null;
    industry: string | null;
    sizeBand: string | null;
    location: string | null;
    description: string | null;
  } | null;
  research: {
    id: string;
    url: string;
    title: string | null;
    excerpt: string | null;
    simulated: boolean;
  }[];
  icp: {
    industries: string[];
    companySizes: string[];
    regions: string[];
    notes: string | null;
  } | null;
};

/** Ids the model may cite as evidence sources, with a short display label. */
export function sourceCatalog(input: QualifyInput): Map<string, string> {
  const catalog = new Map<string, string>([["lead_form", "lead form"]]);
  if (input.company) catalog.set("company_record", "company record");
  input.research.forEach((r, i) => {
    let host = r.url;
    try {
      host = new URL(r.url).hostname;
    } catch {
      /* keep the raw url */
    }
    catalog.set(`research_${i + 1}`, `research: ${host}`);
  });
  return catalog;
}
