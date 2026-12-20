import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { createGmailInbox } = await import("@/lib/integrations/gmail-inbox/live");
const { bodyText, htmlToText, parseFrom } = await import("@/lib/integrations/gmail-inbox/mime");
const { InboxError } = await import("@/lib/integrations/gmail-inbox/types");
const { simulatedInbox, SIMULATED_INBOX } =
  await import("@/lib/integrations/gmail-inbox/simulated");
const { GOOGLE_TOKEN_URL } = await import("@/lib/integrations/google/oauth");

const SECRET = "refresh-token-never-echoed";
const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64url");

const MESSAGE = {
  id: "18c1f0a2b3",
  threadId: "18c1f0a2b3",
  labelIds: ["Label_7"],
  internalDate: "1766066700000",
  payload: {
    mimeType: "multipart/mixed",
    headers: [
      { name: "From", value: '"Hannah Okoye" <Hannah.Okoye@Tidewater.example>' },
      { name: "Subject", value: "Demo request" },
    ],
    parts: [
      {
        mimeType: "multipart/alternative",
        parts: [
          {
            mimeType: "text/plain",
            body: { data: b64("Hi — can we see a demo? Ünïcode ok.\r\n") },
          },
          { mimeType: "text/html", body: { data: b64("<p>Hi <b>HTML</b></p>") } },
        ],
      },
      {
        mimeType: "text/plain",
        filename: "notes.txt",
        body: { attachmentId: "att1", data: b64("attachment text") },
      },
    ],
  },
};

function fakeGmail(opts: { labels?: unknown[]; list?: unknown; failWith?: Response } = {}) {
  const calls: { path: string; auth: string | null }[] = [];
  let tokenCalls = 0;
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.href === GOOGLE_TOKEN_URL) {
      tokenCalls++;
      return json(200, { access_token: "ya29.access" });
    }
    calls.push({
      path: url.pathname + url.search,
      auth: new Headers(init?.headers).get("authorization"),
    });
    if (opts.failWith) return opts.failWith.clone();
    if (url.pathname.endsWith("/labels"))
      return json(200, {
        labels: opts.labels ?? [
          { id: "INBOX", name: "INBOX", type: "system" },
          { id: "Label_7", name: "leadpilot-inbound", type: "user" },
        ],
      });
    if (url.pathname.endsWith("/messages"))
      return json(200, opts.list ?? { messages: [{ id: "18c1f0a2b3", threadId: "18c1f0a2b3" }] });
    if (url.pathname.endsWith("/messages/18c1f0a2b3")) return json(200, MESSAGE);
    return json(404, { error: { code: 404, errors: [{ reason: "notFound" }] } });
  });
  const inbox = createGmailInbox({
    clientId: "client",
    clientSecret: "secret",
    refreshToken: SECRET,
    label: "leadpilot-inbound",
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
  return { inbox, calls, tokenCalls: () => tokenCalls };
}

describe("Gmail inbox (live adapter)", () => {
  it("reads only the configured label, newest first, with a bearer token", async () => {
    const g = fakeGmail();
    const refs = await g.inbox.listMessages(20);
    expect(refs).toEqual([{ id: "18c1f0a2b3", threadId: "18c1f0a2b3" }]);
    expect(g.calls.map((c) => c.path)).toEqual([
      "/gmail/v1/users/me/labels",
      "/gmail/v1/users/me/messages?labelIds=Label_7&maxResults=20",
    ]);
    expect(g.calls.every((c) => c.auth === "Bearer ya29.access")).toBe(true);
  });

  it("decodes a message: sender, subject, date and the text/plain body (attachments ignored)", async () => {
    const g = fakeGmail();
    const m = await g.inbox.getMessage("18c1f0a2b3");
    expect(g.calls.at(-1)!.path).toBe("/gmail/v1/users/me/messages/18c1f0a2b3?format=full");
    expect(m).toMatchObject({
      fromEmail: "hannah.okoye@tidewater.example",
      fromName: "Hannah Okoye",
      subject: "Demo request",
      text: "Hi — can we see a demo? Ünïcode ok.",
    });
    expect(m.receivedAt?.toISOString()).toBe("2025-12-18T14:05:00.000Z");
  });

  it("reuses the access token across requests", async () => {
    const g = fakeGmail();
    await g.inbox.listMessages(5);
    await g.inbox.getMessage("18c1f0a2b3");
    expect(g.tokenCalls()).toBe(1);
  });

  it("treats an empty label (no messages field) as no messages", async () => {
    const g = fakeGmail({ list: { resultSizeEstimate: 0 } });
    expect(await g.inbox.listMessages(20)).toEqual([]);
  });

  it("matches the label name case-insensitively and fails clearly when it is missing", async () => {
    const ok = fakeGmail({ labels: [{ id: "Label_9", name: "LeadPilot-Inbound" }] });
    await ok.inbox.listMessages(1);
    expect(ok.calls.at(-1)!.path).toContain("labelIds=Label_9");
    const missing = fakeGmail({ labels: [{ id: "INBOX", name: "INBOX" }] });
    await expect(missing.inbox.listMessages(1)).rejects.toMatchObject({ kind: "invalid" });
  });

  it("rejects message ids that aren't Gmail ids before calling the API", async () => {
    const g = fakeGmail();
    await expect(g.inbox.getMessage("../labels")).rejects.toBeInstanceOf(InboxError);
    expect(g.calls).toHaveLength(0);
  });

  it.each([
    [429, "rateLimitExceeded", "rate_limited", true],
    [403, "userRateLimitExceeded", "rate_limited", true],
    [403, "insufficientPermissions", "auth", false],
    [401, "authError", "auth", false],
    [503, "backendError", "unavailable", true],
    [400, "invalidArgument", "invalid", false],
  ])(
    "maps HTTP %i %s to %s (transient: %s) without leaking details",
    async (status, reason, kind, transient) => {
      const g = fakeGmail({
        failWith: new Response(
          JSON.stringify({ error: { code: status, message: SECRET, errors: [{ reason }] } }),
          { status },
        ),
      });
      const error = await g.inbox.listMessages(1).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(InboxError);
      expect(error).toMatchObject({ kind, transient });
      expect(String((error as Error).message)).not.toContain(SECRET);
    },
  );
});

describe("MIME helpers", () => {
  it("parses From headers", () => {
    expect(parseFrom("Dana Reyes <Dana@X.example>")).toEqual({
      name: "Dana Reyes",
      email: "dana@x.example",
    });
    expect(parseFrom('"Reyes, Dana" <dana@x.example>')).toEqual({
      name: "Reyes, Dana",
      email: "dana@x.example",
    });
    expect(parseFrom("dana@x.example")).toEqual({ name: null, email: "dana@x.example" });
    expect(parseFrom("<dana@x.example>")).toEqual({ name: null, email: "dana@x.example" });
    expect(parseFrom("not an address")).toEqual({ name: null, email: null });
    expect(parseFrom(null)).toEqual({ name: null, email: null });
  });

  it("falls back to HTML as text, dropping scripts and tags", () => {
    expect(
      bodyText({
        mimeType: "text/html",
        body: {
          data: b64(
            "<style>p{}</style><p>Hello&nbsp;there</p><script>alert(1)</script><p>A &amp; B</p>",
          ),
        },
      }),
    ).toBe("Hello there\nA & B");
    expect(htmlToText("line<br>two")).toBe("line\ntwo");
    expect(bodyText(undefined)).toBe("");
  });

  it("caps very long bodies", () => {
    const text = bodyText({ mimeType: "text/plain", body: { data: b64("x".repeat(20_000)) } });
    expect(text).toHaveLength(8_000);
  });
});

describe("simulated inbox", () => {
  it("is fictional, stable and labeled simulated", async () => {
    expect(simulatedInbox.simulated).toBe(true);
    const refs = await simulatedInbox.listMessages(20);
    expect(refs.map((r) => r.id)).toEqual(SIMULATED_INBOX.map((m) => m.id));
    for (const m of SIMULATED_INBOX) {
      expect(m.fromEmail).toMatch(/\.example$/);
      expect(await simulatedInbox.getMessage(m.id)).toEqual(m);
    }
    await expect(simulatedInbox.getMessage("nope")).rejects.toMatchObject({ kind: "not_found" });
  });
});
