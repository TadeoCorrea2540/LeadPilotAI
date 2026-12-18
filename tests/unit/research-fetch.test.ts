import http from "node:http";
import type { AddressInfo } from "node:net";
import zlib from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { safeFetch, type SafeFetchOptions } from "@/lib/research/safe-fetch";
import { FetchError, parseFetchUrl } from "@/lib/research/url";
import { isBlockedAddress } from "@/lib/security/ip";

describe("isBlockedAddress", () => {
  it.each([
    "127.0.0.1",
    "127.255.255.254",
    "0.0.0.0",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254", // cloud metadata
    "100.64.0.1", // CGNAT
    "192.0.2.10",
    "198.18.0.1",
    "224.0.0.1",
    "255.255.255.255",
    "::",
    "::1",
    "fe80::1",
    "fe80::1%en0",
    "fc00::1",
    "fd12:3456::1",
    "ff02::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:169.254.169.254",
    "::ffff:10.0.0.1",
    "::127.0.0.1",
    "64:ff9b::a00:1", // NAT64 of 10.0.0.1
    "64:ff9b::7f00:1",
    "64:ff9b:1::1",
    "2002:7f00:1::1", // 6to4 of 127.0.0.1
    "2001:db8::1",
    "2001::1", // Teredo
    "not-an-ip",
    "",
  ])("blocks %s", (ip) => {
    expect(isBlockedAddress(ip)).toBe(true);
  });

  it.each([
    "93.184.215.14",
    "8.8.8.8",
    "1.1.1.1",
    "172.32.0.1",
    "100.128.0.1",
    "2606:4700:4700::1111",
    "2a00:1450:4001:80b::200e",
    "::ffff:8.8.8.8",
    "64:ff9b::808:808", // NAT64 of 8.8.8.8
  ])("allows public %s", (ip) => {
    expect(isBlockedAddress(ip)).toBe(false);
  });
});

describe("parseFetchUrl", () => {
  const code = (raw: string, base?: string) => {
    try {
      parseFetchUrl(raw, base);
      return "ok";
    } catch (e) {
      return e instanceof FetchError ? e.code : "other";
    }
  };

  it("allows public http(s) on default ports", () => {
    expect(code("https://example.com/about")).toBe("ok");
    expect(code("http://example.com:80/")).toBe("ok");
    expect(code("https://93.184.215.14/")).toBe("ok");
    expect(parseFetchUrl("https://example.com/a#frag").hash).toBe("");
  });

  it.each([
    ["ftp://example.com/", "blocked_protocol"],
    ["file:///etc/passwd", "blocked_protocol"],
    ["gopher://example.com/", "blocked_protocol"],
    ["data:text/html,hi", "blocked_protocol"],
    ["javascript:alert(1)", "blocked_protocol"],
    ["https://user:pass@example.com/", "invalid_url"],
    ["https://example.com:8443/", "blocked_port"],
    ["http://example.com:22/", "blocked_port"],
    ["http://localhost/", "blocked_host"],
    ["http://LOCALHOST./", "blocked_host"],
    ["http://app.localhost/", "blocked_host"],
    ["http://printer.local/", "blocked_host"],
    ["http://metadata.google.internal/", "blocked_host"],
    ["http://intranet/", "blocked_host"],
    ["http://127.0.0.1/", "blocked_address"],
    ["http://2130706433/", "blocked_address"], // decimal 127.0.0.1
    ["http://0x7f.1/", "blocked_address"], // hex shorthand
    ["http://017700000001/", "blocked_address"], // octal
    ["http://169.254.169.254/latest/meta-data/", "blocked_address"],
    ["http://[::1]/", "blocked_address"],
    ["http://[::ffff:127.0.0.1]/", "blocked_address"],
    ["http://[fd00::1]/", "blocked_address"],
    ["not a url", "invalid_url"],
  ])("rejects %s (%s)", (raw, expected) => {
    expect(code(raw)).toBe(expected);
  });

  it("validates relative redirects against the base", () => {
    expect(code("/next", "https://example.com/a")).toBe("ok");
    expect(code("//127.0.0.1/", "https://example.com/a")).toBe("blocked_address");
  });
});

// ─── safeFetch against a local server ───────────────────────────────────────
// The test policy treats 127.0.0.1 as the only "public" address and maps fake
// hostnames to addresses, so redirects and DNS answers can be exercised offline.

let server: http.Server;
let port = 0;
const big = "x".repeat(50_000);

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    switch (url.pathname) {
      case "/ok":
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end("<title>Hi</title><p>Hello</p>");
        return;
      case "/redirect-ok":
        res.writeHead(302, { location: "/ok" });
        res.end();
        return;
      case "/redirect-metadata":
        res.writeHead(302, { location: `http://169.254.169.254:${port}/latest/meta-data/` });
        res.end();
        return;
      case "/redirect-private-name":
        res.writeHead(301, { location: `http://internal-api.test:${port}/ok` });
        res.end();
        return;
      case "/redirect-ftp":
        res.writeHead(302, { location: "ftp://public.test/file" });
        res.end();
        return;
      case "/loop":
        res.writeHead(302, { location: "/loop" });
        res.end();
        return;
      case "/big":
        res.writeHead(200, { "content-type": "text/html" });
        res.end(big);
        return;
      case "/gzip-bomb": {
        res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" });
        res.end(zlib.gzipSync(Buffer.alloc(5_000_000, 0x41)));
        return;
      }
      case "/image":
        res.writeHead(200, { "content-type": "image/png" });
        res.end(Buffer.alloc(10));
        return;
      case "/missing":
        res.writeHead(404, { "content-type": "text/html" });
        res.end("nope");
        return;
      case "/slow":
        res.writeHead(200, { "content-type": "text/html" });
        res.write("<p>start");
        return; // never ends
      case "/hang":
        return; // never answers
      default:
        res.writeHead(500);
        res.end();
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});

const DNS: Record<string, string> = {
  "public.test": "127.0.0.1",
  "internal-api.test": "10.0.0.5",
};

const testOptions = (extra: SafeFetchOptions = {}): SafeFetchOptions => ({
  ports: { "http:": [port], "https:": [443] },
  isAllowedAddress: (ip) => ip === "127.0.0.1",
  resolve: async (host) => {
    const address = DNS[host];
    if (!address) throw new Error("ENOTFOUND");
    return [{ address, family: 4 }];
  },
  timeoutMs: 2000,
  ...extra,
});

const url = (path: string, host = "public.test") => `http://${host}:${port}${path}`;

async function errorCode(p: Promise<unknown>) {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof FetchError ? e.code : String(e);
  }
}

describe("safeFetch", () => {
  it("fetches an allowed page and follows a same-site redirect", async () => {
    const page = await safeFetch(url("/redirect-ok"), testOptions());
    expect(page.status).toBe(200);
    expect(page.body).toContain("Hello");
    expect(page.url).toBe(url("/ok"));
    expect(page.redirects).toEqual([url("/redirect-ok")]);
  });

  it("returns error statuses without reading the body", async () => {
    const page = await safeFetch(url("/missing"), testOptions());
    expect(page).toMatchObject({ status: 404, body: "" });
  });

  it("blocks a redirect to the cloud metadata address", async () => {
    expect(await errorCode(safeFetch(url("/redirect-metadata"), testOptions()))).toBe(
      "blocked_address",
    );
  });

  it("blocks a redirect to a name that resolves to a private address", async () => {
    expect(await errorCode(safeFetch(url("/redirect-private-name"), testOptions()))).toBe(
      "blocked_address",
    );
  });

  it("blocks a redirect to another protocol", async () => {
    expect(await errorCode(safeFetch(url("/redirect-ftp"), testOptions()))).toBe(
      "blocked_protocol",
    );
  });

  it("stops redirect loops", async () => {
    expect(await errorCode(safeFetch(url("/loop"), testOptions()))).toBe("too_many_redirects");
  });

  it("with the real policy, refuses loopback by literal and by DNS answer", async () => {
    const real: SafeFetchOptions = {
      ports: { "http:": [port], "https:": [443] },
      resolve: async () => [{ address: "127.0.0.1", family: 4 }],
      timeoutMs: 2000,
    };
    expect(await errorCode(safeFetch(url("/ok", "127.0.0.1"), real))).toBe("blocked_address");
    // DNS rebinding: a public-looking name that answers with loopback.
    expect(await errorCode(safeFetch(url("/ok"), real))).toBe("blocked_address");
  });

  it("refuses a name when any of its addresses is private", async () => {
    const mixed = testOptions({
      resolve: async () => [
        { address: "127.0.0.1", family: 4 },
        { address: "10.0.0.1", family: 4 },
      ],
    });
    expect(await errorCode(safeFetch(url("/ok"), mixed))).toBe("blocked_address");
  });

  it("caps the body size", async () => {
    const page = await safeFetch(url("/big"), testOptions({ maxBytes: 1000 }));
    expect(page.truncated).toBe(true);
    expect(page.body.length).toBe(1000);
  });

  it("caps decompressed size (gzip bomb)", async () => {
    const page = await safeFetch(url("/gzip-bomb"), testOptions({ maxBytes: 10_000 }));
    expect(page.truncated).toBe(true);
    expect(page.body.length).toBe(10_000);
  });

  it("times out on a server that never answers or never finishes", async () => {
    const started = Date.now();
    expect(await errorCode(safeFetch(url("/hang"), testOptions({ timeoutMs: 300 })))).toBe(
      "timeout",
    );
    expect(await errorCode(safeFetch(url("/slow"), testOptions({ timeoutMs: 300 })))).toBe(
      "timeout",
    );
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("rejects content types the caller does not accept", async () => {
    const onlyHtml = testOptions({ acceptContentType: (t) => t.startsWith("text/html") });
    expect(await errorCode(safeFetch(url("/image"), onlyHtml))).toBe("unsupported_content");
  });

  it("reports names that do not resolve as network errors", async () => {
    expect(await errorCode(safeFetch(url("/ok", "nowhere.test"), testOptions()))).toBe("network");
  });
});
