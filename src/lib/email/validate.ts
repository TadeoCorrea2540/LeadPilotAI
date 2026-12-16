/**
 * Checks a draft for content the inputs don't support: numbers, claims,
 * links and leftover placeholders. Flags are advice for the human reviewer;
 * `error` flags must be fixed before the draft can be approved.
 */

export type DraftFlagCode =
  | "unfilled_placeholder"
  | "unsupported_number"
  | "unsupported_claim"
  | "unverified_link"
  | "unsupported_personalization"
  | "subject_style"
  | "length";

export type DraftFlag = {
  code: DraftFlagCode;
  severity: "error" | "warning";
  message: string;
  excerpt?: string;
};

export type DraftContext = {
  /** Everything the draft may draw on: lead form, company record, research, assessment, offering. */
  texts: (string | null | undefined)[];
};

const PLACEHOLDER =
  /\{\{[^}]*\}\}|\[(?:[^\]\n]{0,40}\b(?:name|company|insert|your|first|title|date|time|link)\b[^\]\n]{0,40})\]/gi;

/** Phrases that assert facts about the sender we cannot verify from the inputs. */
const CLAIMS: { pattern: RegExp; label: string }[] = [
  { pattern: /\bguarantee(?:d|s)?\b/i, label: "a guarantee" },
  { pattern: /\b(?:certified|accredited)\b/i, label: "a certification" },
  { pattern: /\b(?:gdpr|hipaa|soc ?2|iso ?27001|pci)\b/i, label: "a compliance claim" },
  { pattern: /\bcompliant\b/i, label: "a compliance claim" },
  { pattern: /\baward(?:s|-winning)?\b/i, label: "an award" },
  {
    pattern: /(?:#\s?1\b|\bnumber one\b|\bindustry[- ]leading\b|\bbest[- ]in[- ]class\b)/i,
    label: "a ranking",
  },
  { pattern: /\bcase stud(?:y|ies)\b/i, label: "a case study" },
  {
    pattern:
      /\b(?:clients|customers|companies|teams) (?:like|such as)\b|\btrusted by\b|\bwe(?:'ve| have) helped\b|\bour (?:clients|customers) (?:see|saw|get|got|report)\b/i,
    label: "other customers or their results",
  },
  { pattern: /\bproven\b/i, label: "a proven result" },
  { pattern: /\b(?:roi|return on investment)\b/i, label: "a return on investment" },
];

const URL = /\bhttps?:\/\/[^\s)>\]"']+|\bwww\.[^\s)>\]"']+/gi;

// Numbers with optional currency, separators and a unit that turns them into a claim.
const NUMBER = /(?:[$€£]\s?)?\d[\d,.]*(?:\s?(?:%|percent|x\b|k\b|m\b))?/gi;

const numberKey = (raw: string) => {
  const digits = raw.replace(/[^\d.]/g, "").replace(/\.+$/, "");
  return digits.replace(/^0+(?=\d)/, "");
};

function numbersIn(text: string): Set<string> {
  const keys = new Set<string>();
  for (const m of text.matchAll(NUMBER)) {
    const key = numberKey(m[0]);
    if (key) keys.add(key);
  }
  return keys;
}

const clip = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function sentenceAround(text: string, index: number): string {
  const start = Math.max(text.lastIndexOf(".", index), text.lastIndexOf("\n", index)) + 1;
  const endDot = text.slice(index).search(/[.!?\n]/);
  const end = endDot === -1 ? text.length : index + endDot + 1;
  return clip(text.slice(start, end).trim());
}

export function validateDraft(
  draft: { subject: string; body: string },
  context: DraftContext,
): DraftFlag[] {
  const flags: DraftFlag[] = [];
  const text = `${draft.subject}\n${draft.body}`;
  const source = context.texts.filter(Boolean).join("\n");
  const sourceLower = source.toLowerCase();

  for (const m of text.matchAll(PLACEHOLDER)) {
    flags.push({
      code: "unfilled_placeholder",
      severity: "error",
      message: `Replace the placeholder ${m[0]} before approving.`,
      excerpt: m[0],
    });
  }

  const known = numbersIn(source);
  const seenNumbers = new Set<string>();
  for (const m of text.matchAll(NUMBER)) {
    const key = numberKey(m[0]);
    // 0 and 1 read as words ("one quick question"), not as claims.
    if (!key || key === "0" || key === "1" || known.has(key) || seenNumbers.has(key)) continue;
    seenNumbers.add(key);
    flags.push({
      code: "unsupported_number",
      severity: "warning",
      message: `“${m[0].trim()}” doesn't appear in the lead's details, the company record or your offering.`,
      excerpt: sentenceAround(text, m.index ?? 0),
    });
  }

  for (const { pattern, label } of CLAIMS) {
    const m = pattern.exec(text);
    if (!m) continue;
    // A claim the inputs already make (e.g. the offering mentions it) is supported.
    if (sourceLower.includes(m[0].toLowerCase())) continue;
    flags.push({
      code: "unsupported_claim",
      severity: "warning",
      message: `Mentions ${label}, which nothing in the inputs supports.`,
      excerpt: sentenceAround(text, m.index),
    });
  }

  for (const m of text.matchAll(URL)) {
    const url = m[0].replace(/[.,;:!?]+$/, "");
    if (sourceLower.includes(url.toLowerCase())) continue;
    flags.push({
      code: "unverified_link",
      severity: "warning",
      message: `The link ${clip(url, 60)} isn't from the inputs; check it before sending.`,
      excerpt: url,
    });
  }

  const subject = draft.subject.trim();
  if (
    subject.length > 90 ||
    /!{2,}|\?{2,}/.test(subject) ||
    /\b[A-Z]{5,}\b/.test(subject.replace(/\b(?:CRM|B2B|SaaS|API|HTTP)\b/g, ""))
  ) {
    flags.push({
      code: "subject_style",
      severity: "warning",
      message: "The subject is long or shouty, which reads as spam.",
      excerpt: clip(subject),
    });
  }

  const words = draft.body.trim().split(/\s+/).filter(Boolean).length;
  if (words > 250) {
    flags.push({
      code: "length",
      severity: "warning",
      message: `The body has ${words} words; first replies work best under 200.`,
    });
  }

  return flags;
}

export const hasBlockingFlags = (flags: readonly DraftFlag[]) =>
  flags.some((f) => f.severity === "error");
