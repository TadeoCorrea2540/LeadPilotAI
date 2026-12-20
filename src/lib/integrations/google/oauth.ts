import "server-only";

export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

export type GoogleOAuthConfig = { clientId: string; clientSecret: string; refreshToken: string };

/**
 * The refresh token could not be exchanged. Nothing reached the API yet.
 * `transient`: Google couldn't be reached or was busy (worth retrying later);
 * otherwise the credentials were refused.
 */
export class GoogleAuthError extends Error {
  constructor(
    message: string,
    readonly transient = false,
  ) {
    super(message);
    this.name = "GoogleAuthError";
  }
}

/** Exchanges the stored refresh token for a short-lived access token. */
export async function googleAccessToken(
  config: GoogleOAuthConfig,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 15_000,
): Promise<string> {
  return (await googleToken(config, fetchImpl, timeoutMs)).accessToken;
}

/**
 * Same exchange, also returning the scopes granted to the token (the token
 * response's space-separated `scope` field), so a connection test can say
 * which permission is missing.
 */
export async function googleToken(
  config: GoogleOAuthConfig,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 15_000,
): Promise<{ accessToken: string; scopes: string[] }> {
  let res: Response;
  try {
    res = await fetchImpl(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: config.refreshToken,
        grant_type: "refresh_token",
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new GoogleAuthError("Could not reach Google to authorize the request.", true);
  }
  if (!res.ok)
    throw new GoogleAuthError(
      `Google authorization failed (HTTP ${res.status}).`,
      res.status === 429 || res.status >= 500,
    );
  const json = (await res.json().catch(() => null)) as {
    access_token?: unknown;
    scope?: unknown;
  } | null;
  if (typeof json?.access_token !== "string")
    throw new GoogleAuthError("Google authorization returned no access token.");
  const scopes =
    typeof json.scope === "string"
      ? json.scope.split(" ").filter((x) => /^https?:\/\/\S+$/.test(x))
      : [];
  return { accessToken: json.access_token, scopes };
}

export const GOOGLE_SCOPES = {
  gmailSend: "https://www.googleapis.com/auth/gmail.send",
  gmailRead: "https://www.googleapis.com/auth/gmail.readonly",
  calendar: "https://www.googleapis.com/auth/calendar",
} as const;
