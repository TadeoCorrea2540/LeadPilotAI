import { createHash } from "node:crypto";
import { extractPage, looksLikeInstructions } from "./html";
import { ROBOTS_MAX_BYTES, robotsPolicy, type RobotsPolicy } from "./robots";
import type { FetchedPage, SafeFetchOptions } from "./safe-fetch";
import type { ResearchPage, SkippedPage } from "./types";
import { FetchError } from "./url";

/** Same contract as `safeFetch`; the simulated demo fetcher implements it too. */
export type PageFetcher = (url: string, options?: SafeFetchOptions) => Promise<FetchedPage>;

/** Pages tried, in order. Research is a light look at public pages, not a crawl. */
export const CANDIDATE_PATHS = ["/", "/about", "/careers"] as const;
export const MAX_PAGES = 3;

const isHtmlOrText = (contentType: string) =>
  /^(text\/html|application\/xhtml\+xml|text\/plain)\b/.test(contentType) || contentType === "";

const sameSite = (host: string, domain: string) =>
  host === domain || host === `www.${domain}` || `www.${host}` === domain;

export type GatherResult = { pages: ResearchPage[]; skipped: SkippedPage[] };

/**
 * Fetches up to MAX_PAGES public pages of a company's site, honoring robots.txt
 * for every origin it reads from. Failures become `skipped` entries with a
 * reason a person can read; nothing here throws for a single bad page.
 */
export async function gatherPages(
  domain: string,
  fetchPage: PageFetcher,
  now: () => Date = () => new Date(),
): Promise<GatherResult> {
  const pages: ResearchPage[] = [];
  const skipped: SkippedPage[] = [];
  const robots = new Map<string, Promise<RobotsPolicy>>();
  const seen = new Set<string>();

  const robotsFor = (origin: string) => {
    let policy = robots.get(origin);
    if (!policy) {
      policy = fetchPage(`${origin}/robots.txt`, {
        maxRedirects: 5,
        maxBytes: ROBOTS_MAX_BYTES,
        acceptContentType: () => true,
      }).then(
        (r) => robotsPolicy({ status: r.status, body: r.body }),
        () => robotsPolicy("unreachable"),
      );
      robots.set(origin, policy);
    }
    return policy;
  };

  const origin = `https://${domain}`;
  for (const path of CANDIDATE_PATHS) {
    if (pages.length >= MAX_PAGES) break;
    const url = `${origin}${path}`;
    const policy = await robotsFor(origin);
    if (!policy.allows(path)) {
      skipped.push({ url, reason: policy.reason });
      continue;
    }
    let res: FetchedPage;
    try {
      res = await fetchPage(url, { acceptContentType: isHtmlOrText });
    } catch (error) {
      skipped.push({
        url,
        reason: error instanceof FetchError ? error.message : "The page could not be fetched.",
      });
      continue;
    }
    if (res.status >= 400 || res.status < 200) {
      skipped.push({ url, reason: res.status === 404 ? "Page not found" : `HTTP ${res.status}` });
      continue;
    }

    if (res.url.length > 2048) {
      skipped.push({ url, reason: "The page address is too long to store" });
      continue;
    }
    // A redirect may land elsewhere: only the company's own site counts, and
    // the final page must be allowed by that origin's robots.txt too.
    const final = new URL(res.url);
    if (!sameSite(final.hostname, domain)) {
      skipped.push({ url, reason: `Redirected to another site (${final.hostname})` });
      continue;
    }
    if (final.origin !== origin) {
      const finalPolicy = await robotsFor(final.origin);
      if (!finalPolicy.allows(final.pathname + final.search)) {
        skipped.push({ url, reason: finalPolicy.reason });
        continue;
      }
    } else if (!policy.allows(final.pathname + final.search)) {
      skipped.push({ url, reason: policy.reason });
      continue;
    }

    const extracted = res.contentType.startsWith("text/plain")
      ? { title: null, description: null, text: res.body.slice(0, 6000) }
      : extractPage(res.body);
    const text = extracted.text.trim();
    if (!text && !extracted.description) {
      skipped.push({ url, reason: "The page had no readable text" });
      continue;
    }
    const contentHash = createHash("sha256").update(text, "utf8").digest("hex");
    if (seen.has(contentHash) || seen.has(res.url)) {
      skipped.push({ url, reason: "Same content as a page already read" });
      continue;
    }
    seen.add(contentHash).add(res.url);
    pages.push({
      id: `page_${pages.length + 1}`,
      url: res.url,
      title: extracted.title,
      description: extracted.description,
      text,
      retrievedAt: now().toISOString(),
      contentHash,
      flagged: looksLikeInstructions(
        `${extracted.title ?? ""}\n${extracted.description ?? ""}\n${text}`,
      ),
    });
  }
  return { pages, skipped };
}
