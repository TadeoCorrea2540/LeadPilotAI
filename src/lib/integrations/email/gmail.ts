import "server-only";
import { buildMimeMessage, toBase64Url } from "@/lib/email/compose";
import { emailDomain } from "@/lib/leads/normalize";
import { EmailSendError, type EmailSender } from "./types";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
const TIMEOUT_MS = 20_000;

type GmailConfig = {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  /** Lowercase recipient domains live sends may go to (development safety). */
  allowedDomains: string[];
};

async function accessToken(config: GmailConfig): Promise<string> {
  let res: Response;
  try {
    res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: config.refreshToken,
        grant_type: "refresh_token",
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    // Nothing was sent yet: a token failure is a definite failure.
    throw new EmailSendError("Could not reach Google to authorize the send.", false);
  }
  if (!res.ok) throw new EmailSendError(`Google authorization failed (HTTP ${res.status}).`, false);
  const json = (await res.json().catch(() => null)) as { access_token?: unknown } | null;
  if (typeof json?.access_token !== "string")
    throw new EmailSendError("Google authorization returned no access token.", false);
  return json.access_token;
}

/**
 * Sends through the Gmail API as the authorized test account. Refuses any
 * recipient outside the allow-list before touching the network.
 */
export function createGmailSender(config: GmailConfig): EmailSender {
  return {
    name: "gmail",
    simulated: false,
    async send(email) {
      const domain = emailDomain(email.to);
      if (!domain || !config.allowedDomains.includes(domain)) {
        throw new EmailSendError(
          `Live sending is limited to allow-listed domains; ${domain ?? "this address"} is not on the list.`,
          false,
        );
      }
      const token = await accessToken(config);
      const raw = toBase64Url(buildMimeMessage(email));

      let res: Response;
      try {
        res = await fetch(SEND_URL, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify({ raw }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        throw new EmailSendError(
          "The connection to Gmail failed during the send; the email may or may not have been sent.",
          true,
        );
      }
      if (res.status >= 500 || res.status === 408) {
        throw new EmailSendError(
          `Gmail returned HTTP ${res.status}; the email may or may not have been sent.`,
          true,
        );
      }
      if (!res.ok) {
        // 4xx (bad request, auth, quota): Gmail rejected it, nothing was sent.
        throw new EmailSendError(`Gmail rejected the send (HTTP ${res.status}).`, false);
      }
      const json = (await res.json().catch(() => null)) as { id?: unknown } | null;
      if (typeof json?.id !== "string") {
        throw new EmailSendError("Gmail accepted the request but returned no message id.", true);
      }
      return { provider: "gmail", providerMessageId: json.id, simulated: false };
    },
  };
}
