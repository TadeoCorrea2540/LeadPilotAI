/**
 * robots.txt per RFC 9309: groups of user-agent lines with allow/disallow
 * rules; the most specific group for our product token applies (else `*`);
 * the longest matching rule wins and allow wins a tie; `*` and `$` patterns.
 */

export const ROBOTS_PRODUCT_TOKEN = "LeadPilotAI-Research";

type Rule = { allow: boolean; pattern: string };
type Group = { agents: string[]; rules: Rule[] };

/** RFC 9309 asks crawlers to parse at least 500 KiB. */
export const ROBOTS_MAX_BYTES = 512_000;

export function parseRobots(text: string): Group[] {
  const groups: Group[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;
  for (const rawLine of text.slice(0, ROBOTS_MAX_BYTES).split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const value = m[2]!.trim();
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if (key === "allow" || key === "disallow") {
      lastWasAgent = false;
      if (!current) continue; // rules before any user-agent line are ignored
      if (value === "") continue; // an empty disallow means "nothing is disallowed"
      current.rules.push({ allow: key === "allow", pattern: value });
    } else {
      lastWasAgent = false; // sitemap, crawl-delay, …: not part of matching
    }
  }
  return groups;
}

function patternMatches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const regex = body
    .split("*")
    .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${regex}${anchored ? "$" : ""}`).test(path);
}

/** Whether `path` (path + query) may be fetched by `productToken`. */
export function robotsAllows(
  text: string,
  path: string,
  productToken: string = ROBOTS_PRODUCT_TOKEN,
): boolean {
  const groups = parseRobots(text);
  const token = productToken.toLowerCase();
  const own = groups.filter((g) => g.agents.includes(token));
  const applicable = own.length ? own : groups.filter((g) => g.agents.includes("*"));
  const rules = applicable.flatMap((g) => g.rules);

  let best: Rule | null = null;
  for (const rule of rules) {
    if (!patternMatches(rule.pattern, path)) continue;
    if (
      !best ||
      rule.pattern.length > best.pattern.length ||
      (rule.pattern.length === best.pattern.length && rule.allow)
    ) {
      best = rule;
    }
  }
  return best ? best.allow : true;
}

export type RobotsPolicy = { allows: (path: string) => boolean; reason: string };

/**
 * Turns the robots.txt fetch outcome into a policy (RFC 9309 §2.3.1):
 * 2xx → its rules; 4xx → no restrictions; 5xx or unreachable → nothing allowed.
 */
export function robotsPolicy(
  outcome: { status: number; body: string } | "unreachable",
): RobotsPolicy {
  if (outcome === "unreachable" || outcome.status >= 500) {
    return { allows: () => false, reason: "robots.txt could not be read, so the site is skipped" };
  }
  if (outcome.status >= 400) return { allows: () => true, reason: "no robots.txt" };
  return {
    allows: (path) => robotsAllows(outcome.body, path),
    reason: "disallowed by the site's robots.txt",
  };
}
