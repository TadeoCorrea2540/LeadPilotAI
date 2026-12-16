import { z } from "zod";

/**
 * Environment schemas. This module holds no values and is safe to import anywhere
 * (tests import it directly). Read values through `env/server.ts` or `env/public.ts`.
 *
 * Integration credentials are optional: a missing credential means the integration
 * runs in demo/simulated mode and the Integration Center shows "Configuration required".
 */

const optionalString = z
  .string()
  .trim()
  .transform((v) => (v === "" ? undefined : v))
  .optional();

/** Shared secrets (HMAC keys etc.) must be long enough to resist guessing. */
const optionalSecret = optionalString.pipe(
  z.string().min(32, "must be at least 32 characters").optional(),
);

const optionalUrl = optionalString.pipe(z.url().optional());

const bool = (fallback: boolean) =>
  optionalString.pipe(z.stringbool().optional()).transform((v) => v ?? fallback);

const csv = optionalString.transform((v) =>
  v
    ? v
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    : [],
);

export const publicEnvSchema = z.object({
  NEXT_PUBLIC_SITE_URL: optionalUrl.transform((v) => v ?? "http://localhost:3000"),
  NEXT_PUBLIC_SUPABASE_URL: optionalUrl,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: optionalString,
});

export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),

  // Supabase (server only)
  SUPABASE_SECRET_KEY: optionalString,

  // AI provider
  AI_PROVIDER: z.enum(["fixture", "anthropic", "openai"]).default("fixture"),
  ANTHROPIC_API_KEY: optionalString,
  OPENAI_API_KEY: optionalString,
  AI_MODEL_QUALIFY: z.string().min(1).default("claude-haiku-5-5"),
  AI_MODEL_RESEARCH: z.string().min(1).default("claude-opus-5-5"),
  AI_MODEL_AGENT: z.string().min(1).default("claude-opus-5-5"),
  AI_PRICING_JSON: optionalString,

  // Company research
  RESEARCH_PROVIDER: z.enum(["fixture", "fetch", "none"]).default("fixture"),

  // Orchestration
  ORCHESTRATOR_DRIVER: z.enum(["inline", "n8n"]).default("inline"),
  N8N_WEBHOOK_BASE_URL: optionalUrl,
  APP_TO_N8N_SECRET: optionalSecret,
  N8N_TO_APP_SECRET: optionalSecret,

  // Inbound webhooks and scheduled jobs
  LEAD_WEBHOOK_SECRET: optionalSecret,
  CRON_SECRET: optionalSecret,

  // HubSpot
  HUBSPOT_ACCESS_TOKEN: optionalString,

  // Google (Gmail + Calendar) for the dedicated development workspace
  GOOGLE_CLIENT_ID: optionalString,
  GOOGLE_CLIENT_SECRET: optionalString,
  GOOGLE_REFRESH_TOKEN: optionalString,
  GMAIL_INGEST_LABEL: optionalString,
  GOOGLE_CALENDAR_ID: optionalString,

  // Email safety: live sends are only allowed to these recipient domains.
  EMAIL_ALLOWED_RECIPIENT_DOMAINS: csv,

  // Demo mode
  DEMO_ALLOW_LIVE_AI: bool(false),
  DEMO_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(24),
  // New demo sessions allowed per client IP per hour (anonymous sign-in + clone).
  DEMO_STARTS_PER_IP_PER_HOUR: z.coerce.number().int().min(1).max(10_000).default(10),

  // Exposes /dev/* pages (design system showcase) in production builds, for visual QA.
  ENABLE_DEV_PAGES: bool(false),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;
export type ServerEnv = z.infer<typeof serverEnvSchema>;

/** Names of variables that must never be referenced from client code. */
export const SERVER_ONLY_ENV_KEYS = Object.keys(serverEnvSchema.shape).filter(
  (k) => k !== "NODE_ENV",
);

export function formatEnvError(error: z.ZodError): string {
  return error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
}
