import { normalizeEmail } from "./normalize";

export type DedupeCandidate = {
  id: string;
  email: string;
  companyDomain: string | null;
  source: string;
  externalSourceId: string | null;
};

export type DedupeInput = {
  email: string;
  companyDomain: string | null;
  source: string;
  externalSourceId?: string | null;
};

export type DedupeResult =
  /** Same external record or same email: never create a second active lead. */
  | { kind: "duplicate"; reason: "external_id" | "email"; leadId: string }
  /** Same company domain: allowed (several people per company), but surfaced. */
  | { kind: "same_company"; leadIds: string[] }
  | { kind: "none" };

/**
 * Decides whether an incoming lead duplicates an active one. Precedence:
 * external source id, then normalized email; a shared company domain is only
 * informational.
 */
export function findDuplicate(input: DedupeInput, candidates: DedupeCandidate[]): DedupeResult {
  if (input.externalSourceId) {
    const match = candidates.find(
      (c) => c.source === input.source && c.externalSourceId === input.externalSourceId,
    );
    if (match) return { kind: "duplicate", reason: "external_id", leadId: match.id };
  }
  const email = normalizeEmail(input.email);
  const byEmail = candidates.find((c) => normalizeEmail(c.email) === email);
  if (byEmail) return { kind: "duplicate", reason: "email", leadId: byEmail.id };
  if (input.companyDomain) {
    const same = candidates.filter((c) => c.companyDomain === input.companyDomain).map((c) => c.id);
    if (same.length) return { kind: "same_company", leadIds: same };
  }
  return { kind: "none" };
}
