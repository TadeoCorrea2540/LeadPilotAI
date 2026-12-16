import { createHash } from "node:crypto";

/**
 * Drafts never contain the contact's name or the sender's name until the last
 * moment: the model writes these placeholders and the app fills them in, so no
 * contact name is sent to the AI provider.
 */
export const PLACEHOLDERS = { firstName: "{{first_name}}", senderName: "{{sender_name}}" } as const;

export function firstNameOf(fullName: string | null | undefined): string {
  const first = (fullName ?? "").trim().split(/\s+/)[0] ?? "";
  return first || "there";
}

export function fillPlaceholders(
  text: string,
  values: { firstName: string; senderName: string },
): string {
  return text
    .replaceAll(PLACEHOLDERS.firstName, values.firstName)
    .replaceAll(PLACEHOLDERS.senderName, values.senderName);
}

/** Header values can never carry a line break (header injection). */
export function sanitizeHeader(value: string): string {
  return value
    .replace(/[\r\n]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** Normalizes body text: LF line ends, no trailing spaces, at most one blank line in a row. */
export function normalizeBody(body: string): string {
  return body
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/\s+$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Same digest as public.email_content_hash(subject, body) in the database. */
export function contentHash(subject: string, body: string): string {
  return createHash("sha256").update(`${subject}\n${body}`).digest("hex");
}

function encodeWord(value: string): string {
  // RFC 2047 encoded-word for non-ASCII header text.
  return /^[\x20-\x7e]*$/.test(value)
    ? value
    : `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

/**
 * RFC 5322 message, plain text, base64 body. `messageId` lets a person find the
 * exact message in the Sent folder if delivery has to be confirmed by hand.
 */
export function buildMimeMessage(input: {
  to: string;
  subject: string;
  body: string;
  messageId: string;
  from?: string;
}): string {
  const headers = [
    ...(input.from ? [`From: ${sanitizeHeader(input.from)}`] : []),
    `To: ${sanitizeHeader(input.to)}`,
    `Subject: ${encodeWord(sanitizeHeader(input.subject))}`,
    `Message-ID: <${sanitizeHeader(input.messageId)}>`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
  ];
  const body = Buffer.from(input.body.replace(/\r?\n/g, "\r\n"), "utf8")
    .toString("base64")
    .replace(/.{76}/g, "$&\r\n");
  return `${headers.join("\r\n")}\r\n\r\n${body}`;
}

export function toBase64Url(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}
