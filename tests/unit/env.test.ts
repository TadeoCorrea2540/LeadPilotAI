import { describe, expect, it } from "vitest";
import { publicEnvSchema, serverEnvSchema } from "@/lib/env/schema";

describe("serverEnvSchema", () => {
  it("defaults to safe demo-friendly settings when nothing is configured", () => {
    const env = serverEnvSchema.parse({});
    expect(env.AI_PROVIDER).toBe("fixture");
    expect(env.RESEARCH_PROVIDER).toBe("fixture");
    expect(env.ORCHESTRATOR_DRIVER).toBe("inline");
    expect(env.DEMO_ALLOW_LIVE_AI).toBe(false);
    expect(env.DEMO_TTL_HOURS).toBe(24);
    expect(env.EMAIL_ALLOWED_RECIPIENT_DOMAINS).toEqual([]);
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
  });

  it("treats empty strings as unset", () => {
    const env = serverEnvSchema.parse({ ANTHROPIC_API_KEY: "", HUBSPOT_ACCESS_TOKEN: "  " });
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.HUBSPOT_ACCESS_TOKEN).toBeUndefined();
  });

  it("treats blank choices and model ids as their defaults", () => {
    const env = serverEnvSchema.parse({
      EMAIL_DELIVERY: "",
      AI_PROVIDER: " ",
      AI_MODEL_DRAFT: "",
    });
    expect(env.EMAIL_DELIVERY).toBe("simulated");
    expect(env.AI_PROVIDER).toBe("fixture");
    expect(env.AI_MODEL_DRAFT).toBe("claude-opus-5-5");
    expect(serverEnvSchema.safeParse({ EMAIL_DELIVERY: "smtp" }).success).toBe(false);
  });

  it("rejects short shared secrets", () => {
    const result = serverEnvSchema.safeParse({ LEAD_WEBHOOK_SECRET: "too-short" });
    expect(result.success).toBe(false);
  });

  it("accepts 32+ character shared secrets", () => {
    const secret = "x".repeat(32);
    expect(serverEnvSchema.parse({ CRON_SECRET: secret }).CRON_SECRET).toBe(secret);
  });

  it("parses booleans and recipient domain lists", () => {
    const env = serverEnvSchema.parse({
      DEMO_ALLOW_LIVE_AI: "true",
      EMAIL_ALLOWED_RECIPIENT_DOMAINS: " Example.test, sandbox.example.com ,",
    });
    expect(env.DEMO_ALLOW_LIVE_AI).toBe(true);
    expect(env.EMAIL_ALLOWED_RECIPIENT_DOMAINS).toEqual(["example.test", "sandbox.example.com"]);
  });

  it("rejects unknown provider names", () => {
    expect(serverEnvSchema.safeParse({ AI_PROVIDER: "gpt" }).success).toBe(false);
  });

  it("rejects a malformed n8n URL", () => {
    expect(serverEnvSchema.safeParse({ N8N_WEBHOOK_BASE_URL: "not a url" }).success).toBe(false);
  });
});

describe("publicEnvSchema", () => {
  it("only exposes non-secret variables", () => {
    for (const key of Object.keys(publicEnvSchema.shape)) {
      expect(key.startsWith("NEXT_PUBLIC_")).toBe(true);
      expect(key).not.toMatch(/SECRET|TOKEN|PASSWORD|SERVICE_ROLE|API_KEY/);
    }
  });

  it("defaults the site URL for local development", () => {
    expect(publicEnvSchema.parse({}).NEXT_PUBLIC_SITE_URL).toBe("http://localhost:3000");
  });
});
