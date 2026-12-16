/**
 * Lead normalization. Pure functions: no I/O, safe on client and server.
 * Normalizing never guesses: an input we can't parse becomes `null`, not a
 * plausible-looking value.
 */

/** Consumer mailbox providers: their domain says nothing about the lead's company. */
export const FREE_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "yahoo.com",
  "ymail.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "gmx.com",
  "gmx.net",
  "mail.com",
  "zoho.com",
  "yandex.com",
  "hey.com",
  "fastmail.com",
]);

const DOMAIN_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Trims and collapses internal whitespace; keeps the person's own casing. */
export function normalizeName(name: string): string {
  return name.normalize("NFC").trim().replace(/\s+/g, " ");
}

/** Optional free text: trimmed, collapsed blank lines, empty → null. */
export function normalizeText(value: string | null | undefined): string | null {
  if (value == null) return null;
  const text = value
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text === "" ? null : text;
}

/**
 * Domain from a URL or bare host: lowercase, no scheme, credentials, port,
 * path or leading "www.". Returns null when the result is not a valid domain.
 */
export function normalizeDomain(input: string | null | undefined): string | null {
  if (!input) return null;
  let host = input.trim().toLowerCase();
  if (host === "") return null;
  host = host.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  host = host.replace(/^[^@/]*@/, "");
  host = host.split(/[/?#]/, 1)[0] ?? "";
  host = host.replace(/:\d+$/, "").replace(/\.$/, "");
  host = host.replace(/^www\./, "");
  return DOMAIN_RE.test(host) && host.length <= 253 ? host : null;
}

export function emailDomain(email: string): string | null {
  const at = email.lastIndexOf("@");
  return at === -1 ? null : normalizeDomain(email.slice(at + 1));
}

/**
 * The company domain for a lead: the website if given, otherwise the email
 * domain unless it belongs to a consumer mailbox provider.
 */
export function companyDomainFor(email: string, website?: string | null): string | null {
  const fromWebsite = normalizeDomain(website);
  if (fromWebsite) return fromWebsite;
  const fromEmail = emailDomain(email);
  return fromEmail && !FREE_EMAIL_DOMAINS.has(fromEmail) ? fromEmail : null;
}

/** Canonical https URL for a domain (display and storage); never fetched here. */
export function websiteUrlFor(domain: string): string {
  return `https://${domain}`;
}
