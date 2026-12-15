import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/types/database.types";
import { supabaseConfig } from "./config";

export type SessionClaims = { sub: string; email?: string; is_anonymous?: boolean };

/**
 * Refreshes the auth session (rotating cookies when needed) and returns the
 * verified JWT claims. Must run once per navigation, before rendering.
 */
export async function updateSession(
  request: NextRequest,
): Promise<{ response: NextResponse; claims: SessionClaims | null }> {
  let response = NextResponse.next({ request });
  const config = supabaseConfig();
  if (!config) return { response, claims: null };

  const supabase = createServerClient<Database>(config.url, config.key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        // Prevents CDNs from caching a response that sets one user's session.
        for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
      },
    },
  });

  // Do not run code between client creation and getClaims(): it would make
  // session refresh race-prone.
  const { data } = await supabase.auth.getClaims();
  const claims = (data?.claims as SessionClaims | undefined) ?? null;
  return { response, claims };
}

/** Redirect that keeps any refreshed session cookies from `from`. */
export function redirectWithCookies(url: URL, from: NextResponse): NextResponse {
  const redirect = NextResponse.redirect(url);
  for (const cookie of from.cookies.getAll()) redirect.cookies.set(cookie);
  for (const header of ["cache-control", "expires", "pragma"]) {
    const value = from.headers.get(header);
    if (value) redirect.headers.set(header, value);
  }
  return redirect;
}
