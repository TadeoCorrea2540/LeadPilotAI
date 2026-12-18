/**
 * Turns fetched HTML into plain text. Pure string processing: no DOM, no
 * script execution, no resource loading. Script, style and embedded content
 * are dropped entirely; the result is only ever shown as text and passed to
 * the AI as untrusted data.
 */

export type ExtractedPage = { title: string | null; description: string | null; text: string };

/** Longest text kept per page (enough for an about page; bounded prompt size). */
export const MAX_PAGE_TEXT = 6000;

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  copy: "©",
  reg: "®",
  trade: "™",
  middot: "·",
  bull: "•",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code =
        e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      // Control characters and invalid code points are dropped.
      if (!Number.isFinite(code) || code < 32 || code > 0x10ffff || (code >= 0x7f && code < 0xa0))
        return " ";
      return String.fromCodePoint(code);
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

const clean = (s: string) =>
  decodeEntities(s)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​-‏‪-‮⁦-⁩]/g, "")
    .replace(/[ \t\f\v ]+/g, " ")
    .trim();

/** Elements whose content is never page text. */
const DROPPED = [
  "script",
  "style",
  "noscript",
  "template",
  "svg",
  "math",
  "iframe",
  "object",
  "embed",
  "canvas",
  "head",
  "select",
  "button",
  "form",
];

/** Elements that end a line of text. */
const BLOCK =
  /<\/?(p|div|section|article|main|header|footer|aside|nav|h[1-6]|li|ul|ol|tr|td|th|table|br|hr|blockquote|pre|dd|dt|dl|figcaption)\b[^>]*>/gi;

function metaContent(html: string, name: string): string | null {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = tag.match(/\b(?:name|property)\s*=\s*["']?([^"'\s>]+)/i)?.[1]?.toLowerCase();
    if (key !== name) continue;
    const content = tag.match(/\bcontent\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const value = content?.[2] ?? content?.[3] ?? content?.[4];
    if (value) return clean(value).slice(0, 500) || null;
  }
  return null;
}

export function extractPage(html: string): ExtractedPage {
  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch
    ? clean(titleMatch[1]!.replace(/<[^>]*>/g, "")).slice(0, 300) || null
    : null;
  const description = metaContent(html, "description") ?? metaContent(html, "og:description");

  let body = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, " ");
  for (const tag of DROPPED) {
    body = body.replace(new RegExp(`<${tag}\\b[\\s\\S]*?<\\/${tag}\\s*>`, "gi"), " ");
    // An unclosed dropped element hides everything after it.
    body = body.replace(new RegExp(`<${tag}\\b[\\s\\S]*$`, "i"), " ");
  }
  const text = body
    .replace(BLOCK, "\n")
    .replace(/<[^>]*>/g, " ")
    .split("\n")
    .map(clean)
    .filter(Boolean)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .slice(0, MAX_PAGE_TEXT);
  return { title, description, text };
}

/**
 * Phrases that address an AI system rather than a human reader. A page with
 * them is still used as data, but it is flagged so a person can see that the
 * site tried to steer automated readers.
 */
const INSTRUCTION_PATTERNS = [
  /\bignore (all |any )?(the )?(previous|prior|above|earlier) (instructions|prompts?|rules)/i,
  /\bdisregard (all |any )?(the )?(previous|prior|above|your) (instructions|rules|guidelines)/i,
  /\b(system|developer) (prompt|message|instructions?)\b/i,
  /\byou are (now|no longer) (an?|the)\b/i,
  /\b(as an|dear) (ai|llm|language model|assistant)\b/i,
  /<\/?\s*untrusted_source/i,
  /\b(assistant|system)\s*:/i,
];

export function looksLikeInstructions(text: string): boolean {
  return INSTRUCTION_PATTERNS.some((p) => p.test(text));
}
