import "server-only";

export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

export type GoogleOAuthConfig = { clientId: string; clientSecret: string; refreshToken: string };

/** The refresh token could not be exchanged. Nothing reached the API yet. */
export class GoogleAuthError extends Error {
  constructor(message: string) {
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
    throw new GoogleAuthError("Could not reach Google to authorize the request.");
  }
  if (!res.ok) throw new GoogleAuthError(`Google authorization failed (HTTP ${res.status}).`);
  const json = (await res.json().catch(() => null)) as { access_token?: unknown } | null;
  if (typeof json?.access_token !== "string")
    throw new GoogleAuthError("Google authorization returned no access token.");
  return json.access_token;
}
