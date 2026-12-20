import "server-only";
import { checkAnthropic } from "@/lib/ai/anthropic";
import type { ServerEnv } from "@/lib/env/schema";
import { createGoogleCalendar } from "./calendar/google";
import { CalendarError } from "./calendar/types";
import { createGmailInbox } from "./gmail-inbox/live";
import { InboxError } from "./gmail-inbox/types";
import { GOOGLE_SCOPES, GoogleAuthError, googleToken } from "./google/oauth";
import { createHubSpotCrm } from "./hubspot/live";
import { CrmError } from "./hubspot/types";
import { checkN8n } from "./n8n/live";
import { integrationConfig, type IntegrationProvider } from "./status";

export type ConnectionTestResult =
  /** demo: simulated, nothing contacted. skipped: not configured, nothing to test. */
  | { kind: "demo" | "skipped"; message: string }
  | { kind: "live"; ok: boolean; message: string; accountLabel: string | null };

const NAMES: Record<IntegrationProvider, string> = {
  anthropic: "the Claude API",
  gmail: "Gmail",
  google_calendar: "Google Calendar",
  hubspot: "HubSpot",
  n8n: "n8n",
};

/** Errors whose messages are written by our adapters: status codes and reasons, no secrets. */
const SAFE_ERRORS = [GoogleAuthError, InboxError, CalendarError, CrmError];

function safeMessage(provider: IntegrationProvider, error: unknown): string {
  if (SAFE_ERRORS.some((E) => error instanceof E)) return (error as Error).message.slice(0, 300);
  return `The connection test for ${NAMES[provider]} failed unexpectedly.`;
}

const hasScope = (scopes: string[], ...wanted: string[]) =>
  scopes.includes("https://mail.google.com/") || wanted.some((w) => scopes.includes(w));

/**
 * One read-only check per provider; nothing is created, sent or changed.
 * Messages are built from status codes and our own text, never from env values
 * or provider response bodies.
 */
export async function testConnection(
  provider: IntegrationProvider,
  env: ServerEnv,
  ws: { id: string; isDemo: boolean },
  fetchImpl: typeof fetch = fetch,
): Promise<ConnectionTestResult> {
  const config = integrationConfig(provider, env, ws);
  if (config.state === "demo")
    return {
      kind: "demo",
      message: `Simulated test: demo workspaces never contact ${NAMES[provider]}.`,
    };
  if (config.state !== "ready") return { kind: "skipped", message: config.summary };

  const live = (ok: boolean, message: string, accountLabel: string | null = null) =>
    ({ kind: "live", ok, message, accountLabel }) as const;

  try {
    switch (provider) {
      case "anthropic": {
        const r = await checkAnthropic(env.ANTHROPIC_API_KEY!, env.AI_MODEL_QUALIFY, fetchImpl);
        return live(r.ok, r.message, r.ok ? env.AI_MODEL_QUALIFY : null);
      }

      case "gmail": {
        const google = {
          clientId: env.GOOGLE_CLIENT_ID!,
          clientSecret: env.GOOGLE_CLIENT_SECRET!,
          refreshToken: env.GOOGLE_REFRESH_TOKEN!,
        };
        const { scopes } = await googleToken(google, fetchImpl);
        const sending = env.EMAIL_DELIVERY === "gmail";
        const reading = env.GMAIL_INGEST_WORKSPACE_ID?.toLowerCase() === ws.id.toLowerCase();
        if (scopes.length) {
          if (
            sending &&
            !hasScope(
              scopes,
              GOOGLE_SCOPES.gmailSend,
              "https://www.googleapis.com/auth/gmail.compose",
              "https://www.googleapis.com/auth/gmail.modify",
            )
          )
            return live(false, "The Google token can't send email: it lacks the gmail.send scope.");
          if (
            reading &&
            !hasScope(
              scopes,
              GOOGLE_SCOPES.gmailRead,
              "https://www.googleapis.com/auth/gmail.modify",
            )
          )
            return live(
              false,
              "The Google token can't read mail: it lacks the gmail.readonly scope.",
            );
        }
        if (reading) {
          const inbox = createGmailInbox({ ...google, label: env.GMAIL_INGEST_LABEL!, fetchImpl });
          await inbox.listMessages(1);
          return live(
            true,
            `Google accepted the credentials and the label "${inbox.label}" exists.`,
            inbox.label,
          );
        }
        return live(true, "Google accepted the credentials. No email was sent.");
      }

      case "google_calendar": {
        const google = {
          clientId: env.GOOGLE_CLIENT_ID!,
          clientSecret: env.GOOGLE_CLIENT_SECRET!,
          refreshToken: env.GOOGLE_REFRESH_TOKEN!,
        };
        const { scopes } = await googleToken(google, fetchImpl);
        if (scopes.length && !scopes.some((s) => s.startsWith(GOOGLE_SCOPES.calendar)))
          return live(false, "The Google token has no Calendar scope.");
        const calendar = createGoogleCalendar({
          ...google,
          calendarId: env.GOOGLE_CALENDAR_ID!,
          fetchImpl,
        });
        const { timeZone } = await calendar.describe();
        return live(
          true,
          `The calendar was found${timeZone ? ` (time zone ${timeZone})` : ""}. No event was created.`,
          timeZone ? `Time zone ${timeZone}` : null,
        );
      }

      case "hubspot": {
        await createHubSpotCrm({ accessToken: env.HUBSPOT_ACCESS_TOKEN!, fetchImpl }).check();
        return live(true, "HubSpot accepted the private app token (contacts readable).");
      }

      case "n8n": {
        const r = await checkN8n(env.N8N_WEBHOOK_BASE_URL!, fetchImpl);
        return live(r.ok, r.message, r.ok ? new URL(env.N8N_WEBHOOK_BASE_URL!).host : null);
      }
    }
  } catch (error) {
    return live(false, safeMessage(provider, error));
  }
}
