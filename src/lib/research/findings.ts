import { z } from "zod";
import type { ResearchFindings, SkippedPage } from "./types";

/**
 * Reads stored research back defensively: the server wrote it, but it is
 * shown to people, so anything malformed is dropped rather than rendered.
 * Only http(s) URLs survive (they become links).
 */
const httpUrl = z
  .string()
  .max(2048)
  .refine((u) => /^https?:\/\//i.test(u));
const text = (max: number) => z.string().max(max);
const cited = z.object({ value: text(300), sourceUrl: httpUrl });

const findingsSchema = z.object({
  summary: text(1000).nullable().catch(null),
  summarySources: z.array(httpUrl).catch([]),
  industry: cited.nullable().catch(null),
  location: cited.nullable().catch(null),
  products: z.array(cited).catch([]),
  signals: z.array(z.object({ fact: text(400), sourceUrl: httpUrl })).catch([]),
  unknowns: z.array(text(200)).catch([]),
  flaggedSources: z.array(httpUrl).catch([]),
});

export function parseFindings(value: unknown): ResearchFindings | null {
  const parsed = findingsSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function parseSkipped(value: unknown): SkippedPage[] {
  const parsed = z
    .array(z.object({ url: httpUrl, reason: text(300) }))
    .max(20)
    .safeParse(value);
  return parsed.success ? parsed.data : [];
}
