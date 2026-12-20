import { MAX_BODY_CHARS } from "./types";

/** Gmail MessagePart (users.messages, format=full). */
export type GmailPart = {
  mimeType?: string;
  filename?: string;
  headers?: { name?: string; value?: string }[];
  body?: { data?: string; size?: number; attachmentId?: string };
  parts?: GmailPart[];
};

export const header = (part: GmailPart | undefined, name: string): string | null => {
  const hit = part?.headers?.find((h) => h.name?.toLowerCase() === name.toLowerCase());
  return typeof hit?.value === "string" ? hit.value : null;
};

/** "Dana Reyes <dana@x.example>" → { name, email }. Email lowercased; null when absent. */
export function parseFrom(value: string | null): { name: string | null; email: string | null } {
  if (!value) return { name: null, email: null };
  const angle = /^\s*(?:"?([^"<]*?)"?\s*)?<([^<>\s]+@[^<>\s]+)>\s*$/.exec(value);
  if (angle) {
    const name = angle[1]?.trim() || null;
    return { name, email: angle[2]!.toLowerCase() };
  }
  const bare = /^\s*([^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)\s*$/.exec(value);
  return bare ? { name: null, email: bare[1]!.toLowerCase() } : { name: null, email: null };
}

/** Gmail body data is base64url. */
const decode = (data: string | undefined) =>
  data ? Buffer.from(data, "base64url").toString("utf8") : "";

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  "#39": "'",
  nbsp: " ",
};

/** Readable text from HTML: drops scripts/styles/tags, keeps line breaks. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e: string) => ENTITIES[e] ?? "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function findPart(part: GmailPart | undefined, mimeType: string): GmailPart | null {
  if (!part) return null;
  if (part.mimeType?.toLowerCase() === mimeType && !part.filename && part.body?.data) return part;
  for (const child of part.parts ?? []) {
    const hit = findPart(child, mimeType);
    if (hit) return hit;
  }
  return null;
}

/** The message's text: the first text/plain part, else text/html as text. Attachments are ignored. */
export function bodyText(payload: GmailPart | undefined): string {
  const plain = findPart(payload, "text/plain");
  const text = plain
    ? decode(plain.body?.data)
    : htmlToText(decode(findPart(payload, "text/html")?.body?.data));
  return text.replace(/\r\n/g, "\n").trim().slice(0, MAX_BODY_CHARS);
}
