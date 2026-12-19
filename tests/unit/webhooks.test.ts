import { describe, expect, it, vi } from "vitest";
import { createN8nOrchestrator } from "@/lib/integrations/n8n/live";
import {
  SIGNATURE_TOLERANCE_SECONDS,
  signBody,
  signedHeaders,
  verifySignedRequest,
  workspaceWebhookKey,
} from "@/lib/security/signature";
import { toIngestPayload, webhookLeadSchema } from "@/lib/validation/webhook-lead";

const KEY = "k".repeat(64);
const NOW = Date.UTC(2026, 11, 18, 12, 0, 0);
const body = JSON.stringify({ full_name: "Ada", email: "ada@example.com" });

const headersFor = (overrides: Record<string, string | null> = {}, at = NOW) => {
  const base: Record<string, string | null> = {
    ...signedHeaders(KEY, body, "delivery-0001", at),
    ...overrides,
  };
  return new Headers(Object.entries(base).filter((e): e is [string, string] => e[1] !== null));
};

describe("signed requests", () => {
  it("accepts a correctly signed request inside the window", () => {
    expect(verifySignedRequest(headersFor(), body, KEY, NOW)).toEqual({
      ok: true,
      timestamp: Math.floor(NOW / 1000),
      idempotencyKey: "delivery-0001",
    });
    const late = NOW + (SIGNATURE_TOLERANCE_SECONDS - 1) * 1000;
    expect(verifySignedRequest(headersFor(), body, KEY, late).ok).toBe(true);
  });

  it("rejects a changed body, a wrong key, a stale or future timestamp", () => {
    expect(verifySignedRequest(headersFor(), `${body} `, KEY, NOW)).toEqual({
      ok: false,
      reason: "bad_signature",
    });
    expect(verifySignedRequest(headersFor(), body, "x".repeat(64), NOW)).toMatchObject({
      reason: "bad_signature",
    });
    const stale = NOW + (SIGNATURE_TOLERANCE_SECONDS + 1) * 1000;
    expect(verifySignedRequest(headersFor(), body, KEY, stale)).toMatchObject({
      reason: "stale_timestamp",
    });
    const future = headersFor({}, NOW + 10 * 60_000);
    expect(verifySignedRequest(future, body, KEY, NOW)).toMatchObject({
      reason: "stale_timestamp",
    });
  });

  it("rejects missing or malformed headers before anything else", () => {
    expect(
      verifySignedRequest(headersFor({ "x-lp-signature": null }), body, KEY, NOW),
    ).toMatchObject({
      reason: "missing_headers",
    });
    expect(
      verifySignedRequest(headersFor({ "x-lp-timestamp": "12.5" }), body, KEY, NOW),
    ).toMatchObject({
      reason: "bad_timestamp",
    });
    expect(verifySignedRequest(headersFor(), body, "", NOW)).toMatchObject({
      reason: "missing_headers",
    });
    // A signature without the sha256= prefix is not the same signature.
    const bare = signBody(KEY, Math.floor(NOW / 1000), body).replace("sha256=", "");
    expect(verifySignedRequest(headersFor({ "x-lp-signature": bare }), body, KEY, NOW).ok).toBe(
      false,
    );
  });

  it("requires a usable idempotency key on signed requests", () => {
    for (const key of [null, "short", "has space in it", "x".repeat(201)]) {
      expect(
        verifySignedRequest(headersFor({ "x-lp-idempotency-key": key }), body, KEY, NOW),
      ).toMatchObject({
        ok: false,
        reason: "bad_idempotency_key",
      });
    }
  });

  it("derives a different webhook key per workspace, independent of case", () => {
    const a = workspaceWebhookKey(KEY, "6E5A0000-0000-4000-8000-000000000001");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(workspaceWebhookKey(KEY, "6e5a0000-0000-4000-8000-000000000001"));
    expect(a).not.toBe(workspaceWebhookKey(KEY, "6e5a0000-0000-4000-8000-000000000002"));
    expect(a).not.toBe(workspaceWebhookKey("m".repeat(64), "6e5a0000-0000-4000-8000-000000000001"));
  });
});

describe("webhook lead payload", () => {
  it("normalizes like the manual form and ignores unknown fields", () => {
    const parsed = webhookLeadSchema.parse({
      external_id: " form-1 ",
      full_name: "  ada   lovelace ",
      email: " Ada@Engines.Example ",
      company_name: "Analytical Engines",
      website: "https://www.engines.example/about",
      urgency: "high",
      utm_source: "ignored",
    });
    expect(toIngestPayload(parsed)).toMatchObject({
      external_id: "form-1",
      source: "webhook",
      email: "ada@engines.example",
      company_domain: "engines.example",
      urgency: "high",
    });
    expect(toIngestPayload(parsed)).not.toHaveProperty("utm_source");
  });

  it("reports problems with the public field names", () => {
    const result = webhookLeadSchema.safeParse({
      full_name: "",
      email: "not-an-email",
      urgency: "asap",
    });
    expect(result.success).toBe(false);
    const paths = result.error!.issues.map((i) => i.path.join("."));
    expect(paths).toContain("urgency");
    const second = webhookLeadSchema.safeParse({ full_name: "", email: "not-an-email" });
    expect(second.error!.issues.map((i) => i.path.join(".")).sort()).toEqual([
      "email",
      "full_name",
    ]);
    expect(webhookLeadSchema.safeParse({ email: "a@b.example" }).success).toBe(false);
    expect(
      webhookLeadSchema.safeParse({ full_name: "A", email: "a@b.example", source: "gmail" })
        .success,
    ).toBe(false);
  });
});

describe("n8n orchestrator", () => {
  const job = { jobId: "job-1", jobType: "lead.qualify", correlationId: null };

  it("posts a signed hand-off to the job's workflow and accepts a 2xx", async () => {
    const fetchImpl = vi.fn(async () => new Response('{"accepted":true}', { status: 202 }));
    const orchestrator = createN8nOrchestrator({
      webhookBaseUrl: "http://n8n.test/webhook/",
      secret: KEY,
      fetchImpl,
    });
    await expect(orchestrator.handOff(job)).resolves.toEqual({ accepted: true });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://n8n.test/webhook/leadpilot-b-qualify");
    const headers = new Headers(init.headers);
    const check = verifySignedRequest(headers, String(init.body), KEY);
    expect(check).toMatchObject({ ok: true, idempotencyKey: "job:job-1" });
    expect(JSON.parse(String(init.body))).toEqual({
      job_id: "job-1",
      job_type: "lead.qualify",
      correlation_id: null,
    });
  });

  it("reports refusals, errors and unknown job types without throwing", async () => {
    const refused = createN8nOrchestrator({
      webhookBaseUrl: "http://n8n.test/webhook",
      secret: KEY,
      fetchImpl: async () => new Response("", { status: 401 }),
    });
    await expect(refused.handOff(job)).resolves.toEqual({
      accepted: false,
      reason: "n8n answered 401",
    });
    const down = createN8nOrchestrator({
      webhookBaseUrl: "http://n8n.test/webhook",
      secret: KEY,
      fetchImpl: async () => {
        throw new TypeError("fetch failed");
      },
    });
    await expect(down.handOff(job)).resolves.toEqual({
      accepted: false,
      reason: "n8n unreachable",
    });
    const fetchImpl = vi.fn();
    const unknown = createN8nOrchestrator({
      webhookBaseUrl: "http://n8n.test",
      secret: KEY,
      fetchImpl,
    });
    await expect(unknown.handOff({ ...job, jobType: "calendar.book" })).resolves.toMatchObject({
      accepted: false,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
