import type { NextRequest } from "next/server";
import { redirectWithCookies, updateSession } from "@/lib/supabase/proxy";
import { safeNextPath } from "@/lib/auth/redirects";

const AUTH_PAGES = new Set(["/sign-in", "/sign-up", "/forgot-password"]);

export async function proxy(request: NextRequest) {
  const { response, claims } = await updateSession(request);
  const { pathname, search } = request.nextUrl;

  // Signed-out visitors cannot reach the app.
  if (
    !claims &&
    (pathname === "/app" || pathname.startsWith("/app/") || pathname === "/onboarding")
  ) {
    const url = request.nextUrl.clone();
    url.pathname = "/sign-in";
    url.search = `?next=${encodeURIComponent(safeNextPath(pathname + search))}`;
    return redirectWithCookies(url, response);
  }

  // Signed-in (non-demo) users skip the auth forms.
  if (claims && !claims.is_anonymous && AUTH_PAGES.has(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = safeNextPath(request.nextUrl.searchParams.get("next"));
    url.search = "";
    return redirectWithCookies(url, response);
  }

  return response;
}

export const config = {
  matcher: [
    // Everything except static assets and image optimization.
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|brand/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml)$).*)",
  ],
};
