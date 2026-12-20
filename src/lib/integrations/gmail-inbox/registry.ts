import "server-only";
import { serverEnv } from "@/lib/env/server";
import { createGmailInbox } from "./live";
import { simulatedInbox } from "./simulated";
import { InboxError, type InboxAdapter } from "./types";

/** demo: sample inbox · gmail: the configured label · not_configured: nothing to read. */
export type InboxMode = "demo" | "gmail" | "not_configured";

/**
 * Only one workspace (GMAIL_INGEST_WORKSPACE_ID) may read the real mailbox, so
 * nobody else who signs up can pull its messages. Demo workspaces read a
 * fictional sample inbox. Other workspaces have no inbox: fake leads are never
 * created in a real workspace.
 */
export function inboxModeFor(workspace: { id: string; isDemo: boolean }): InboxMode {
  if (workspace.isDemo) return "demo";
  const env = serverEnv();
  return env.GMAIL_INGEST_WORKSPACE_ID?.toLowerCase() === workspace.id.toLowerCase()
    ? "gmail"
    : "not_configured";
}

export function inboxLabel(): string | null {
  return serverEnv().GMAIL_INGEST_LABEL ?? null;
}

export function inboxFor(workspace: { id: string; isDemo: boolean }): InboxAdapter {
  const mode = inboxModeFor(workspace);
  if (mode === "demo") return simulatedInbox;
  if (mode === "not_configured")
    throw new InboxError("auth", "Gmail ingestion isn't set up for this workspace.");
  const env = serverEnv();
  if (
    !env.GOOGLE_CLIENT_ID ||
    !env.GOOGLE_CLIENT_SECRET ||
    !env.GOOGLE_REFRESH_TOKEN ||
    !env.GMAIL_INGEST_LABEL
  ) {
    throw new InboxError(
      "auth",
      "Gmail ingestion needs the Google credentials and GMAIL_INGEST_LABEL.",
    );
  }
  return createGmailInbox({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    refreshToken: env.GOOGLE_REFRESH_TOKEN,
    label: env.GMAIL_INGEST_LABEL,
  });
}
