import { isIP } from "node:net";
import { isBlockedAddress } from "@/lib/security/ip";

export type FetchErrorCode =
  | "invalid_url"
  | "blocked_protocol"
  | "blocked_port"
  | "blocked_host"
  | "blocked_address"
  | "too_many_redirects"
  | "timeout"
  | "unsupported_content"
  | "network";

/** A request the safe fetcher refused or could not complete. Messages are safe to show. */
export class FetchError extends Error {
  constructor(
    readonly code: FetchErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "FetchError";
  }
}

export type UrlPolicy = {
  /** Ports allowed per protocol; default 80 for http and 443 for https only. */
  ports?: { "http:": number[]; "https:": number[] };
  /** Address check for IP-literal hosts (DNS answers are checked at connect time). */
  isAllowedAddress?: (ip: string) => boolean;
};

const DEFAULT_PORTS = { "http:": [80], "https:": [443] };

/** Names that only resolve inside a network, never on the public internet. */
const INTERNAL_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".intranet",
  ".lan",
  ".home.arpa",
  ".corp",
];

/**
 * Parses and validates a URL for a server-side fetch. Only http(s), default
 * ports, no credentials, and a public host. IPv4 shorthand (`http://2130706433`,
 * `0x7f.1`) is normalized by the URL parser first, so it can't sneak past.
 */
export function parseFetchUrl(raw: string, base?: string | URL, policy: UrlPolicy = {}): URL {
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    throw new FetchError("invalid_url", "The address is not a valid URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new FetchError("blocked_protocol", `The ${url.protocol} protocol is not allowed.`);
  }
  if (url.username || url.password) {
    throw new FetchError("invalid_url", "Addresses with credentials are not allowed.");
  }
  const port = url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80;
  if (!(policy.ports ?? DEFAULT_PORTS)[url.protocol].includes(port)) {
    throw new FetchError("blocked_port", `Port ${port} is not allowed.`);
  }

  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (isIP(host)) {
    const allowed = policy.isAllowedAddress ?? ((ip: string) => !isBlockedAddress(ip));
    if (!allowed(host)) throw new FetchError("blocked_address", "That address is not public.");
    return url;
  }
  const name = host.replace(/\.$/, "");
  if (
    name === "" ||
    name === "localhost" ||
    !name.includes(".") ||
    INTERNAL_SUFFIXES.some((s) => name.endsWith(s))
  ) {
    throw new FetchError("blocked_host", "That host is not a public website.");
  }
  url.hash = "";
  return url;
}
