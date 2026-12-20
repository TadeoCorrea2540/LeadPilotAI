import { describe, expect, it, vi } from "vitest";
import { serverEnvSchema, type ServerEnv } from "@/lib/env/schema";
import {
  INTEGRATION_PROVIDERS,
  integrationConfig,
  integrationState,
  type IntegrationProvider,
} from "@/lib/integrations/status";
import { auditFacts, activityQuery, parseActivityFilter } from "@/lib/activity/filters";
import { INTEGRATION_STATUS } from "@/features/integrations/labels";

vi.mock("server-only", () => ({}));
const { testConnection } = await import("@/lib/integrations/connection-test");

const WS = "11111111-2222-3333-4444-555555555555";
const live = { id: WS, isDemo: false };
const demo = { id: WS, isDemo: true };

/** Recognizable values: none may appear in anything returned to the UI. */
const SECRETS = {
  ANTHROPIC_API_KEY: "sk-ant-SENTINEL-anthropic-key",
  GOOGLE_CLIENT_ID: "SENTINEL-client-id.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "SENTINEL-google-client-secret",
  GOOGLE_REFRESH_TOKEN: "SENTINEL-google-refresh-token",
  HUBSPOT_ACCESS_TOKEN: "pat-na1-SENTINEL-hubspot-token",
  APP_TO_N8N_SECRET: "SENTINEL-app-to-n8n-secret-0123456789abcdef",
  N8N_TO_APP_SECRET: "SENTINEL-n8n-to-app-secret-0123456789abcdef",
};

const env = (over: Record<string, string> = {}): ServerEnv => serverEnvSchema.parse(over);

/** Everything configured and switched on. */
const fullEnv = (over: Record<string, string> = {}) =>
  env({
    ...SECRETS,
    AI_PROVIDER: "anthropic",
    EMAIL_DELIVERY: "gmail",
    EMAIL_ALLOWED_RECIPIENT_DOMAINS: "example.com",
    GMAIL_INGEST_WORKSPACE_ID: WS,
    GMAIL_INGEST_LABEL: "leadpilot-inbound",
    CALENDAR_SYNC: "google",
    GOOGLE_CALENDAR_ID: "primary",
    ORCHESTRATOR_DRIVER: "n8n",
    N8N_WEBHOOK_BASE_URL: "http://localhost:5678/webhook",
    ...over,
  });

const passed = { mode: "live", status: "connected", lastTestAt: "2026-12-19T10:00:00Z" };

describe("integration status", () => {
  it("uses the five states the spec names", () => {
    expect(Object.values(INTEGRATION_STATUS).map((s) => s.label)).toEqual(
      expect.arrayContaining([
        "Connected",
        "Disconnected",
        "Demo mode",
        "Configuration required",
        "Error",
      ]),
    );
  });

  it("demo workspaces are always in demo mode, even with every credential set", () => {
    for (const p of INTEGRATION_PROVIDERS) {
      const config = integrationConfig(p, fullEnv(), demo);
      expect(config.state).toBe("demo");
      expect(integrationState(config, passed)).toBe("demo");
    }
  });

  it("a missing credential reads Configuration required, never Connected", () => {
    const cases: [IntegrationProvider, string[]][] = [
      ["anthropic", ["ANTHROPIC_API_KEY"]],
      ["gmail", ["GOOGLE_REFRESH_TOKEN"]],
      ["google_calendar", ["GOOGLE_CALENDAR_ID"]],
      ["hubspot", ["HUBSPOT_ACCESS_TOKEN"]],
      ["n8n", ["N8N_TO_APP_SECRET"]],
    ];
    for (const [provider, unset] of cases) {
      const e = fullEnv(Object.fromEntries(unset.map((k) => [k, ""])));
      const config = integrationConfig(provider, e, live);
      expect(config.state, provider).toBe("missing");
      expect(config.missing, provider).toEqual(expect.arrayContaining(unset));
      // Even if a test passed while the credential was still set.
      expect(integrationState(config, passed), provider).toBe("config_required");
    }
  });

  it("an empty environment requires configuration for every provider", () => {
    // AI_PROVIDER defaults to fixture (off): the rest need settings.
    const e = env({
      AI_PROVIDER: "anthropic",
      EMAIL_DELIVERY: "gmail",
      ORCHESTRATOR_DRIVER: "n8n",
    });
    for (const p of INTEGRATION_PROVIDERS) {
      const state = integrationState(integrationConfig(p, e, live), passed);
      expect([p, state]).toEqual([p, "config_required"]);
    }
  });

  it("is Connected only when configured, switched on and a live test passed", () => {
    for (const p of INTEGRATION_PROVIDERS) {
      const config = integrationConfig(p, fullEnv(), live);
      expect(config.state, p).toBe("ready");
      expect(integrationState(config, null), p).toBe("disconnected");
      expect(integrationState(config, { ...passed, mode: "demo" }), p).toBe("disconnected");
      expect(integrationState(config, { ...passed, status: "error" }), p).toBe("error");
      expect(integrationState(config, passed), p).toBe("connected");
    }
  });

  it("credentials with the switch off read Disconnected", () => {
    const e = fullEnv({
      AI_PROVIDER: "fixture",
      CALENDAR_SYNC: "simulated",
      ORCHESTRATOR_DRIVER: "inline",
      EMAIL_DELIVERY: "simulated",
      GMAIL_INGEST_WORKSPACE_ID: "",
    });
    for (const p of ["anthropic", "google_calendar", "n8n", "gmail"] as const) {
      const config = integrationConfig(p, e, live);
      expect(config.state, p).toBe("off");
      expect(integrationState(config, passed), p).toBe("disconnected");
    }
  });

  it("Gmail reads only into the workspace named by GMAIL_INGEST_WORKSPACE_ID", () => {
    const other = { id: "99999999-2222-3333-4444-555555555555", isDemo: false };
    const config = integrationConfig("gmail", fullEnv({ EMAIL_DELIVERY: "simulated" }), other);
    expect(config.state).toBe("off");
    expect(config.uses.every((u) => !u.on)).toBe(true);
  });

  it("returns setting names, never values", () => {
    for (const e of [fullEnv(), env(), fullEnv({ HUBSPOT_ACCESS_TOKEN: "" })])
      for (const ws of [live, demo])
        for (const p of INTEGRATION_PROVIDERS) {
          const text = JSON.stringify(integrationConfig(p, e, ws));
          for (const secret of Object.values(SECRETS)) expect(text).not.toContain(secret);
        }
  });
});

// ─── Connection tests ───────────────────────────────────────────────────────

type Route = (url: URL, init?: RequestInit) => Response | Promise<Response>;

function fakeFetch(routes: Record<string, Route>) {
  const calls: { url: string; method: string; auth: string | null }[] = [];
  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    calls.push({
      url: url.href,
      method,
      auth: new Headers(
        init?.headers ?? (input instanceof Request ? input.headers : undefined),
      ).get("authorization"),
    });
    const key = `${url.host}${url.pathname}`;
    const route = Object.entries(routes).find(([k]) => key.startsWith(k))?.[1];
    if (!route) return new Response("not found", { status: 404 });
    return route(url, init);
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const googleToken = (scope: string) => () =>
  json(200, { access_token: "ya29.SENTINEL-access-token", expires_in: 3599, scope });

const ALL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/calendar",
].join(" ");

function expectNoSecret(value: unknown) {
  const text = JSON.stringify(value);
  for (const secret of [...Object.values(SECRETS), "ya29.SENTINEL-access-token"])
    expect(text).not.toContain(secret);
}

describe("connection tests", () => {
  it("demo workspaces get a simulated result and contact nothing", async () => {
    const { fetchImpl, calls } = fakeFetch({});
    for (const p of INTEGRATION_PROVIDERS) {
      const r = await testConnection(p, fullEnv(), demo, fetchImpl);
      expect(r.kind).toBe("demo");
    }
    expect(calls).toHaveLength(0);
  });

  it("an unconfigured integration is not tested", async () => {
    const { fetchImpl, calls } = fakeFetch({});
    const r = await testConnection("hubspot", env(), live, fetchImpl);
    expect(r.kind).toBe("skipped");
    expect(calls).toHaveLength(0);
  });

  it("HubSpot: reads one contact with the token", async () => {
    const ok = fakeFetch({
      "api.hubapi.com/crm/v3/objects/contacts": () => json(200, { results: [] }),
    });
    const r = await testConnection("hubspot", fullEnv(), live, ok.fetchImpl);
    expect(r).toMatchObject({ kind: "live", ok: true });
    expect(ok.calls).toEqual([
      expect.objectContaining({ method: "GET", url: expect.stringContaining("limit=1") }),
    ]);

    const denied = fakeFetch({
      "api.hubapi.com/crm/v3/objects/contacts": () =>
        json(401, {
          category: "INVALID_AUTHENTICATION",
          message: `bad ${SECRETS.HUBSPOT_ACCESS_TOKEN}`,
        }),
    });
    const bad = await testConnection("hubspot", fullEnv(), live, denied.fetchImpl);
    expect(bad).toMatchObject({ kind: "live", ok: false });
    expect(bad.message).toMatch(/HTTP 401/);
    expectNoSecret(bad);
  });

  it("Google Calendar: checks the scope, then reads the calendar", async () => {
    const ok = fakeFetch({
      "oauth2.googleapis.com/token": googleToken(ALL_SCOPES),
      "www.googleapis.com/calendar/v3/calendars/primary": () =>
        json(200, { id: "primary", summary: "Test", timeZone: "America/Mexico_City" }),
    });
    const r = await testConnection("google_calendar", fullEnv(), live, ok.fetchImpl);
    expect(r).toMatchObject({
      kind: "live",
      ok: true,
      accountLabel: "Time zone America/Mexico_City",
    });
    expect(ok.calls.every((c) => c.method !== "POST" || c.url.includes("oauth2"))).toBe(true);

    const noScope = fakeFetch({
      "oauth2.googleapis.com/token": googleToken("https://www.googleapis.com/auth/gmail.send"),
    });
    const bad = await testConnection("google_calendar", fullEnv(), live, noScope.fetchImpl);
    expect(bad).toMatchObject({ kind: "live", ok: false });
    expect(bad.message).toMatch(/Calendar scope/);
  });

  it("Gmail: needs gmail.readonly to read and finds the label; sends nothing", async () => {
    const ok = fakeFetch({
      "oauth2.googleapis.com/token": googleToken(ALL_SCOPES),
      "gmail.googleapis.com/gmail/v1/users/me/labels": () =>
        json(200, { labels: [{ id: "Label_1", name: "leadpilot-inbound" }] }),
      "gmail.googleapis.com/gmail/v1/users/me/messages": () => json(200, {}),
    });
    const r = await testConnection("gmail", fullEnv(), live, ok.fetchImpl);
    expect(r).toMatchObject({ kind: "live", ok: true });
    expect(ok.calls.some((c) => c.url.includes("/send"))).toBe(false);

    const sendOnly = fakeFetch({
      "oauth2.googleapis.com/token": googleToken("https://www.googleapis.com/auth/gmail.send"),
    });
    const bad = await testConnection("gmail", fullEnv(), live, sendOnly.fetchImpl);
    expect(bad).toMatchObject({ kind: "live", ok: false });
    expect(bad.message).toMatch(/gmail\.readonly/);

    const refused = fakeFetch({
      "oauth2.googleapis.com/token": () =>
        json(400, { error: "invalid_grant", error_description: SECRETS.GOOGLE_REFRESH_TOKEN }),
    });
    const denied = await testConnection("gmail", fullEnv(), live, refused.fetchImpl);
    expect(denied).toMatchObject({ kind: "live", ok: false });
    expectNoSecret(denied);
  });

  it("n8n: calls /healthz on the instance, not a webhook", async () => {
    const ok = fakeFetch({ "localhost:5678/healthz": () => json(200, { status: "ok" }) });
    const r = await testConnection("n8n", fullEnv(), live, ok.fetchImpl);
    expect(r).toMatchObject({ kind: "live", ok: true, accountLabel: "localhost:5678" });
    expect(ok.calls).toEqual([
      expect.objectContaining({ url: "http://localhost:5678/healthz", auth: null }),
    ]);

    const down = fakeFetch({ "localhost:5678/healthz": () => json(503, {}) });
    expect(await testConnection("n8n", fullEnv(), live, down.fetchImpl)).toMatchObject({
      ok: false,
    });
  });

  it("Claude API: retrieves the configured model, no tokens generated", async () => {
    const ok = fakeFetch({
      "api.anthropic.com/v1/models/claude-haiku-5-5": () =>
        json(200, {
          id: "claude-haiku-5-5",
          type: "model",
          display_name: "Claude Haiku 5.5",
          created_at: "2026-01-01T00:00:00Z",
        }),
    });
    const r = await testConnection("anthropic", fullEnv(), live, ok.fetchImpl);
    expect(r).toMatchObject({ kind: "live", ok: true, accountLabel: "claude-haiku-5-5" });
    expect(ok.calls).toHaveLength(1);
    expect(ok.calls[0]?.url).not.toContain("/messages");

    const denied = fakeFetch({
      "api.anthropic.com/v1/models": () =>
        json(401, {
          type: "error",
          error: { type: "authentication_error", message: "invalid x-api-key" },
        }),
    });
    const bad = await testConnection("anthropic", fullEnv(), live, denied.fetchImpl);
    expect(bad).toMatchObject({
      kind: "live",
      ok: false,
      message: "The Claude API refused the API key.",
    });
  });

  it("no result ever carries a secret", async () => {
    const { fetchImpl } = fakeFetch({
      "oauth2.googleapis.com/token": googleToken(ALL_SCOPES),
      "": () => json(500, { message: Object.values(SECRETS).join(" ") }),
    });
    for (const p of INTEGRATION_PROVIDERS)
      for (const ws of [live, demo])
        expectNoSecret(await testConnection(p, fullEnv(), ws, fetchImpl));
  });
});

describe("activity filters", () => {
  it("falls back to defaults for unknown values", () => {
    expect(parseActivityFilter({ kind: "x", days: "12", actor: "root", before: "nope" })).toEqual({
      kind: "all",
      days: 30,
      actor: null,
      before: null,
    });
    const f = parseActivityFilter({
      kind: "audit",
      days: "7",
      actor: "n8n",
      before: "2026-12-19T10:00:00Z",
    });
    expect(f).toEqual({ kind: "audit", days: 7, actor: "n8n", before: "2026-12-19T10:00:00.000Z" });
    expect(activityQuery(f)).toBe(
      "?kind=audit&days=7&actor=n8n&before=2026-12-19T10%3A00%3A00.000Z",
    );
    expect(activityQuery(parseActivityFilter({}))).toBe("");
  });

  it("audit details keep short scalar values and drop credential-like keys", () => {
    const facts = auditFacts(
      { stage: "new" },
      {
        stage: "qualified",
        api_key: "x",
        token: "y",
        ip_hash: "z",
        note: "a".repeat(200),
        nested: { a: 1 },
      },
    );
    expect(facts).toEqual([
      ["stage", "qualified"],
      ["was stage", "new"],
    ]);
  });
});
