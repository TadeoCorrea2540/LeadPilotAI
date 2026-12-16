import "server-only";
import { serverEnv } from "@/lib/env/server";
import { createGmailSender } from "./gmail";
import { simulatedEmailSender } from "./simulated";
import { EmailSendError, type EmailSender } from "./types";

export type SenderChoice = { sender: EmailSender; reason: "demo" | "simulated" | "gmail" };

/**
 * Demo workspaces always simulate. Live Gmail is an explicit opt-in
 * (EMAIL_DELIVERY=gmail); when it is on but misconfigured we refuse rather
 * than quietly simulating a send the user expects to be real.
 */
export function emailSenderFor(workspace: { isDemo: boolean }): SenderChoice {
  if (workspace.isDemo) return { sender: simulatedEmailSender, reason: "demo" };
  const env = serverEnv();
  if (env.EMAIL_DELIVERY !== "gmail") return { sender: simulatedEmailSender, reason: "simulated" };
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN } = env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REFRESH_TOKEN) {
    throw new EmailSendError(
      "Gmail delivery is enabled but the Google credentials are missing.",
      false,
    );
  }
  if (env.EMAIL_ALLOWED_RECIPIENT_DOMAINS.length === 0) {
    throw new EmailSendError(
      "Gmail delivery needs EMAIL_ALLOWED_RECIPIENT_DOMAINS (test recipients only).",
      false,
    );
  }
  return {
    sender: createGmailSender({
      clientId: GOOGLE_CLIENT_ID,
      clientSecret: GOOGLE_CLIENT_SECRET,
      refreshToken: GOOGLE_REFRESH_TOKEN,
      allowedDomains: env.EMAIL_ALLOWED_RECIPIENT_DOMAINS,
    }),
    reason: "gmail",
  };
}
