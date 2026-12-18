import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import zlib from "node:zlib";
import { isBlockedAddress } from "@/lib/security/ip";
import { FetchError, parseFetchUrl, type UrlPolicy } from "./url";

export type ResolvedAddress = { address: string; family: number };
/** DNS resolution, injectable for tests. */
export type Resolver = (hostname: string) => Promise<ResolvedAddress[]>;

export type SafeFetchOptions = UrlPolicy & {
  /** Whole request budget, all redirects included. */
  timeoutMs?: number;
  /** Most bytes read from a body, after decompression; the rest is cut off. */
  maxBytes?: number;
  maxRedirects?: number;
  userAgent?: string;
  accept?: string;
  /** Checked on 2xx responses before the body is read. */
  acceptContentType?: (contentType: string) => boolean;
  resolve?: Resolver;
};

export type FetchedPage = {
  /** Final URL after redirects. */
  url: string;
  status: number;
  contentType: string;
  body: string;
  truncated: boolean;
  /** URLs that redirected, in order. */
  redirects: string[];
};

export const RESEARCH_USER_AGENT =
  "LeadPilotAI-Research/1.0 (portfolio project; company research for inbound leads)";

const DEFAULTS: Required<
  Pick<SafeFetchOptions, "timeoutMs" | "maxBytes" | "maxRedirects" | "userAgent" | "accept">
> = {
  timeoutMs: 8000,
  maxBytes: 1_000_000,
  maxRedirects: 3,
  userAgent: RESEARCH_USER_AGENT,
  accept: "text/html,application/xhtml+xml,text/plain;q=0.9",
};

const systemResolver: Resolver = (hostname) =>
  dns.promises.lookup(hostname, { all: true, verbatim: true });

/**
 * DNS lookup used by the socket itself: every address the name resolves to
 * must be public, and the connection goes to one of those checked addresses.
 * Checking at connect time (not before the request) defeats DNS rebinding.
 */
function guardedLookup(resolve: Resolver, isAllowed: (ip: string) => boolean): LookupFunction {
  return ((
    hostname: string,
    options: dns.LookupOptions,
    callback: (...args: unknown[]) => void,
  ) => {
    resolve(hostname).then(
      (list) => {
        if (list.length === 0 || list.some((a) => !isAllowed(a.address))) {
          callback(
            new FetchError(
              "blocked_address",
              "The site resolves to an address that is not public.",
            ),
            "",
            0,
          );
        } else if (options.all) {
          callback(null, list);
        } else {
          callback(null, list[0]!.address, list[0]!.family);
        }
      },
      () => callback(new FetchError("network", "The site's name could not be resolved."), "", 0),
    );
  }) as LookupFunction;
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

type Hop = { redirect: string } | { page: Omit<FetchedPage, "url" | "redirects"> };

function charsetOf(contentType: string): string {
  return contentType.match(/charset\s*=\s*"?([\w-]+)/i)?.[1]?.toLowerCase() ?? "utf-8";
}

function decode(bytes: Buffer, contentType: string): string {
  try {
    return new TextDecoder(charsetOf(contentType)).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

function requestOnce(
  url: URL,
  o: SafeFetchOptions & typeof DEFAULTS,
  deadline: number,
  isAllowed: (ip: string) => boolean,
): Promise<Hop> {
  return new Promise<Hop>((resolve, reject) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      reject(new FetchError("timeout", "The site took too long to respond."));
      return;
    }
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const fail = (error: unknown) =>
      done(() => {
        req.destroy();
        reject(
          error instanceof FetchError
            ? error
            : new FetchError("network", "The site could not be reached."),
        );
      });

    const mod = url.protocol === "https:" ? https : http;
    const req = mod.request(
      url,
      {
        method: "GET",
        agent: false, // no pooled sockets: every connection goes through the guarded lookup
        lookup: guardedLookup(o.resolve ?? systemResolver, isAllowed),
        headers: {
          "user-agent": o.userAgent,
          accept: o.accept,
          "accept-encoding": "gzip, deflate, br",
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const location = res.headers.location;
        if (REDIRECTS.has(status) && location) {
          res.resume();
          done(() => resolve({ redirect: location }));
          return;
        }
        const contentType = String(res.headers["content-type"] ?? "").toLowerCase();
        const ok = status >= 200 && status < 300;
        if (!ok) {
          // Callers only need the status of an error response, not its body.
          res.resume();
          done(() => resolve({ page: { status, contentType, body: "", truncated: false } }));
          return;
        }
        if (o.acceptContentType && !o.acceptContentType(contentType)) {
          fail(new FetchError("unsupported_content", "The page is not HTML or text."));
          return;
        }

        const encoding = String(res.headers["content-encoding"] ?? "identity").toLowerCase();
        let body: NodeJS.ReadableStream = res;
        if (encoding === "gzip" || encoding === "x-gzip") body = res.pipe(zlib.createGunzip());
        else if (encoding === "deflate") body = res.pipe(zlib.createInflate());
        else if (encoding === "br") body = res.pipe(zlib.createBrotliDecompress());
        else if (encoding !== "identity" && encoding !== "") {
          fail(new FetchError("unsupported_content", "The page uses an unsupported encoding."));
          return;
        }

        const chunks: Buffer[] = [];
        let size = 0;
        let truncated = false;
        const finish = () =>
          done(() =>
            resolve({
              page: {
                status,
                contentType,
                body: decode(Buffer.concat(chunks), contentType),
                truncated,
              },
            }),
          );
        body.on("data", (chunk: Buffer) => {
          if (truncated) return;
          if (size + chunk.length > o.maxBytes) {
            chunks.push(chunk.subarray(0, o.maxBytes - size));
            size = o.maxBytes;
            truncated = true;
            finish();
            res.destroy();
            return;
          }
          chunks.push(chunk);
          size += chunk.length;
        });
        body.on("end", finish);
        body.on("error", fail);
        res.on("error", fail);
      },
    );
    const timer = setTimeout(
      () => fail(new FetchError("timeout", "The site took too long to respond.")),
      remaining,
    );
    req.on("error", fail);
    req.end();
  });
}

/**
 * GET for untrusted URLs: http(s) on default ports, public addresses only
 * (checked on every hop and every DNS answer), limited redirects, one time
 * budget, and a byte cap applied after decompression. The body is returned as
 * text; nothing in it is executed.
 */
export async function safeFetch(raw: string, options: SafeFetchOptions = {}): Promise<FetchedPage> {
  const o = { ...DEFAULTS, ...options };
  const isAllowed = o.isAllowedAddress ?? ((ip: string) => !isBlockedAddress(ip));
  const deadline = Date.now() + o.timeoutMs;
  let url = parseFetchUrl(raw, undefined, o);
  const redirects: string[] = [];
  for (;;) {
    const hop = await requestOnce(url, o, deadline, isAllowed);
    if ("page" in hop) return { ...hop.page, url: url.toString(), redirects };
    if (redirects.length >= o.maxRedirects) {
      throw new FetchError("too_many_redirects", "The site redirected too many times.");
    }
    redirects.push(url.toString());
    url = parseFetchUrl(hop.redirect, url, o);
  }
}
