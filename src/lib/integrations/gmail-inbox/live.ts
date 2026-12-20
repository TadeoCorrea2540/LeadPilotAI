import "server-only";
import { googleAccessToken, GoogleAuthError, type GoogleOAuthConfig } from "../google/oauth";
import { bodyText, header, parseFrom, type GmailPart } from "./mime";
import { InboxError, type InboxAdapter, type InboxMessageRef } from "./types";

/**
 * Gmail API v1 (developers.google.com/workspace/gmail/api), scope gmail.readonly:
 *   GET /users/me/labels                          find the configured label's id
 *   GET /users/me/messages?labelIds=…&maxResults= newest messages in that label
 *   GET /users/me/messages/{id}?format=full       headers + base64url body parts
 * Read-only: messages are never modified; repeats are recognized by message id.
 */
export const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";
const TIMEOUT_MS = 20_000;

type Config = GoogleOAuthConfig & {
  label: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
};

function reasonOf(json: unknown): string | null {
  const reason = (json as { error?: { errors?: { reason?: unknown }[] } } | null)?.error
    ?.errors?.[0]?.reason;
  return typeof reason === "string" && /^[A-Za-z]{1,40}$/.test(reason) ? reason : null;
}

export function createGmailInbox(config: Config): InboxAdapter {
  const base = (config.baseUrl ?? GMAIL_API).replace(/\/$/, "");
  const fetchImpl = config.fetchImpl ?? fetch;
  const timeoutMs = config.timeoutMs ?? TIMEOUT_MS;
  let labelId: string | null = null;
  // One check reads up to ~20 messages: reuse the access token (valid ~1 h) for a few minutes.
  let cached: { token: string; until: number } | null = null;

  async function accessToken(): Promise<string> {
    if (cached && cached.until > Date.now()) return cached.token;
    const token = await googleAccessToken(config, fetchImpl);
    cached = { token, until: Date.now() + 5 * 60_000 };
    return token;
  }

  async function get(path: string, what: string): Promise<Record<string, unknown>> {
    let token: string;
    try {
      token = await accessToken();
    } catch (error) {
      throw new InboxError(
        "auth",
        error instanceof GoogleAuthError ? error.message : "Google authorization failed.",
      );
    }
    let res: Response;
    try {
      res = await fetchImpl(`${base}${path}`, {
        headers: { authorization: `Bearer ${token}`, accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new InboxError("unavailable", `Gmail could not be reached to ${what}.`);
    }
    const json: unknown = await res.json().catch(() => null);
    if (res.ok && json && typeof json === "object") return json as Record<string, unknown>;
    const reason = reasonOf(json);
    const tag = [`HTTP ${res.status}`, reason].filter(Boolean).join(", ");
    if (res.status === 429 || /RateLimitExceeded$|rateLimitExceeded/.test(reason ?? ""))
      throw new InboxError("rate_limited", `Gmail rate limit reached while trying to ${what}.`);
    if (res.status === 401 || res.status === 403)
      throw new InboxError(
        "auth",
        `Gmail refused access while trying to ${what} (${tag}). Check the credentials and the gmail.readonly scope.`,
      );
    if (res.status === 404) throw new InboxError("not_found", `Gmail couldn't find it (${tag}).`);
    if (res.status >= 500 || res.status === 408)
      throw new InboxError("unavailable", `Gmail could not ${what} right now (${tag}).`);
    throw new InboxError("invalid", `Gmail rejected the request to ${what} (${tag}).`);
  }

  async function resolveLabel(): Promise<string> {
    if (labelId) return labelId;
    const json = await get("/labels", "list labels");
    const labels = Array.isArray(json.labels)
      ? (json.labels as { id?: unknown; name?: unknown }[])
      : [];
    const wanted = config.label.trim();
    const hit =
      labels.find((l) => l.name === wanted) ??
      labels.find(
        (l) => typeof l.name === "string" && l.name.toLowerCase() === wanted.toLowerCase(),
      );
    if (!hit || typeof hit.id !== "string")
      throw new InboxError("invalid", `The Gmail label "${wanted}" doesn't exist in this mailbox.`);
    labelId = hit.id;
    return labelId;
  }

  return {
    name: "gmail",
    simulated: false,
    label: config.label,

    async listMessages(max) {
      const id = await resolveLabel();
      const params = new URLSearchParams({
        labelIds: id,
        maxResults: String(Math.min(Math.max(max, 1), 100)),
      });
      const json = await get(`/messages?${params}`, "list messages");
      // An empty label has no `messages` field.
      const messages = Array.isArray(json.messages) ? (json.messages as InboxMessageRef[]) : [];
      return messages
        .filter((m) => typeof m.id === "string" && /^[A-Za-z0-9_-]{1,255}$/.test(m.id))
        .map((m) => ({ id: m.id, threadId: typeof m.threadId === "string" ? m.threadId : null }));
    },

    async getMessage(id) {
      if (!/^[A-Za-z0-9_-]{1,255}$/.test(id))
        throw new InboxError("invalid", "Invalid message id.");
      const json = await get(`/messages/${id}?format=full`, "read a message");
      const payload = json.payload as GmailPart | undefined;
      const from = parseFrom(header(payload, "From"));
      const internal = Number(json.internalDate);
      return {
        id,
        threadId: typeof json.threadId === "string" ? json.threadId : null,
        fromEmail: from.email,
        fromName: from.name,
        subject: header(payload, "Subject"),
        receivedAt: Number.isFinite(internal) && internal > 0 ? new Date(internal) : null,
        text: bodyText(payload),
      };
    },
  };
}
