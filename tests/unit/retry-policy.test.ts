import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { AiError, type AiErrorCode } from "@/lib/ai/errors";
import { CalendarError } from "@/lib/integrations/calendar/types";
import { EmailSendError } from "@/lib/integrations/email/types";
import { InboxError } from "@/lib/integrations/gmail-inbox/types";
import { CrmError } from "@/lib/integrations/hubspot/types";
import {
  classifyFailure,
  decideAfterFailure,
  MANUALLY_RETRYABLE_JOB_TYPES,
  RETRY_CAP_SECONDS,
  retryDelaySeconds,
  SAFE_TO_RETRY_JOB_TYPES,
} from "@/lib/jobs/retry-policy";

vi.mock("server-only", () => ({}));
const { GoogleAuthError } = await import("@/lib/integrations/google/oauth");
const { authFormLimit } = await import("@/lib/security/rate-limit");
const { PermanentJobError } = await import("@/services/jobs/types");

const ai = (code: AiErrorCode) =>
  new AiError(code, code, { provider: "anthropic", model: "m", latencyMs: 1 });
const pg = (code: string) => ({ code, message: "db", details: "", hint: "" });

describe("failure classification", () => {
  it.each([
    ["AI rate limit", ai("rate_limited"), true],
    ["AI overloaded", ai("overloaded"), true],
    ["AI timeout", ai("timeout"), true],
    ["AI network", ai("network"), true],
    ["AI refusal", ai("refusal"), false],
    ["AI invalid output", ai("invalid_output"), false],
    ["AI auth", ai("auth"), false],
    ["AI bad request", ai("bad_request"), false],
    ["HubSpot 429", new CrmError("rate_limited", "x"), true],
    ["HubSpot down", new CrmError("unavailable", "x"), true],
    ["HubSpot auth", new CrmError("auth", "x"), false],
    ["HubSpot invalid", new CrmError("invalid", "x"), false],
    ["Calendar down", new CalendarError("unavailable", "x"), true],
    ["Calendar auth", new CalendarError("auth", "x"), false],
    ["Gmail rate limit", new InboxError("rate_limited", "x"), true],
    ["Gmail label missing", new InboxError("invalid", "x"), false],
    ["Google unreachable", new GoogleAuthError("x", true), true],
    ["Google refused token", new GoogleAuthError("x"), false],
    ["permanent job error", new PermanentJobError("x"), false],
    ["email, outcome unknown", new EmailSendError("x", true), false],
    ["email, refused", new EmailSendError("x", false), false],
    ["Postgres serialization", pg("40001"), true],
    ["Postgres deadlock", pg("40P01"), true],
    ["Postgres connection", pg("08006"), true],
    ["Postgres too many connections", pg("53300"), true],
    ["rate limit (54000)", pg("54000"), true],
    ["unique violation", pg("23505"), false],
    ["permission denied", pg("42501"), false],
    ["check violation", pg("23514"), false],
    ["timeout", Object.assign(new Error("x"), { name: "TimeoutError" }), true],
    ["fetch failed", new TypeError("fetch failed"), true],
    ["unknown error (bounded by attempts)", new Error("boom"), true],
  ])("%s → transient %s", (_, error, transient) => {
    expect(classifyFailure(error).transient).toBe(transient);
  });
});

describe("backoff", () => {
  it("doubles the ceiling up to an hour and draws from its upper half", () => {
    expect(retryDelaySeconds(1, () => 0)).toBe(30);
    expect(retryDelaySeconds(1, () => 1)).toBe(60);
    expect(retryDelaySeconds(2, () => 0)).toBe(60);
    expect(retryDelaySeconds(2, () => 1)).toBe(120);
    expect(retryDelaySeconds(3, () => 1)).toBe(240);
    expect(retryDelaySeconds(20, () => 1)).toBe(RETRY_CAP_SECONDS);
    expect(retryDelaySeconds(20, () => 0)).toBe(RETRY_CAP_SECONDS / 2);
  });

  it("spreads jobs that failed together", () => {
    const delays = new Set(Array.from({ length: 50 }, () => retryDelaySeconds(3)));
    expect(delays.size).toBeGreaterThan(10);
    for (const d of delays) {
      expect(d).toBeGreaterThanOrEqual(120);
      expect(d).toBeLessThanOrEqual(240);
    }
  });
});

describe("retry decisions", () => {
  const transient = new CrmError("unavailable", "HubSpot down");

  it("retries transient failures of safe jobs until the limit, then stops them", () => {
    for (const type of SAFE_TO_RETRY_JOB_TYPES) {
      expect(
        decideAfterFailure({ type, error: transient, attempts: 1, maxAttempts: 3 }),
      ).toMatchObject({
        action: "retry",
      });
      expect(
        decideAfterFailure({ type, error: transient, attempts: 3, maxAttempts: 3 }),
      ).toMatchObject({
        action: "dead",
      });
    }
  });

  it("never retries a permanent failure", () => {
    expect(
      decideAfterFailure({
        type: "crm.sync",
        error: new CrmError("auth", "x"),
        attempts: 1,
        maxAttempts: 5,
      }),
    ).toMatchObject({ action: "failed" });
  });

  it("never auto-retries non-idempotent actions, whatever the error", () => {
    for (const type of ["email.send", "calendar.create", "integration.test"]) {
      for (const error of [transient, new Error("x"), pg("40001"), new EmailSendError("x", true)]) {
        expect(decideAfterFailure({ type, error, attempts: 1, maxAttempts: 10 }).action).toBe(
          "failed",
        );
      }
    }
    expect(SAFE_TO_RETRY_JOB_TYPES).not.toContain("email.send");
    expect(SAFE_TO_RETRY_JOB_TYPES).not.toContain("calendar.create");
  });

  it("lists the same safe types as the database", () => {
    const dir = join(process.cwd(), "supabase/migrations");
    const file = readdirSync(dir).find((f) => f.endsWith("_retries_recovery_limits.sql"))!;
    const sql = readFileSync(join(dir, file), "utf8");
    const body = sql.slice(sql.indexOf("function public.job_is_safe_to_retry"));
    const list = body.slice(body.indexOf("p_type in ("), body.indexOf(");"));
    const types = [...list.matchAll(/'([a-z_.]+)'/g)].map((m) => m[1]).sort();
    expect(types).toEqual([...MANUALLY_RETRYABLE_JOB_TYPES].sort());
  });
});

describe("public form limits", () => {
  it("gives sign-up and password reset a third of the sign-in budget", () => {
    expect(authFormLimit("sign-in", 30)).toBe(30);
    expect(authFormLimit("sign-up", 30)).toBe(10);
    expect(authFormLimit("password-reset", 30)).toBe(10);
    expect(authFormLimit("password-reset", 3)).toBe(1);
  });
});
