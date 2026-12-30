import { serializeCookieHeader } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getEnv } from "@/server/config/env";
import {
  type CookieToSet,
  hasSessionCookie,
  type PageArea,
  pageRedirect,
  sessionRefresher,
} from "@/server/modules/auth";
import { buildPagePolicy, createNonce, CSP_HEADER, NONCE_HEADER } from "@/server/security/csp";

// Runs before every page and API route (see the matcher below). Three jobs:
// 1. Keep the session cookie fresh (#107). Access tokens last an hour, and a page cannot write
//    cookies, so the refresh has to happen here. It only refreshes: who may see what is still
//    decided by withAuth and withRole in each route, and by the route-group layouts of #126 for
//    pages.
// 2. Turn guests away from the guarded pages (#126, option b): no session cookie at all means a
//    307 to /sign-in. A layout can't answer 307 in production, because the prerendered shell has
//    already gone out with a 200, so this cookie check gives guests a real redirect and nothing of
//    the page. It only looks for the cookie: no decoding and no Supabase call, since it runs on
//    every request, prefetches included. The real check stays in the layouts: an expired or
//    revoked session, a deactivated account and the role (a Member on /admin) are theirs.
// 3. Content Security Policy with a fresh nonce (PBI-011.3), on pages only. Permanent. API routes
//    keep the policy from next.config.ts.

/** The guarded pages and the route group each belongs to, as in app/(member), (admin) and (consent). */
function guardedArea(pathname: string): PageArea | null {
  if (/^\/admin(\/|$)/.test(pathname)) return "admin";
  if (/^\/chat(\/|$)/.test(pathname)) return "member";
  if (pathname === "/consent") return "consent";
  return null;
}

/** Sign-in and sign-out write the session themselves; a refresh here would race with them. */
const WRITES_ITS_OWN_SESSION = /^\/api\/auth\//;

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isPage = !pathname.startsWith("/api/");
  const changed: CookieToSet[] = [];
  const cacheHeaders: Record<string, string> = {};

  if (!WRITES_ITS_OWN_SESSION.test(pathname)) {
    await sessionRefresher.refresh({
      getAll: () => request.cookies.getAll(),
      setAll: (cookies, headers) => {
        changed.push(...cookies);
        Object.assign(cacheHeaders, headers);
      },
    });
  }

  // Upstream: the page or route of THIS request reads the new token, not the expired one. This
  // must come before the headers are copied below, or the page renders with the expired cookie.
  for (const { name, value } of changed) {
    if (value) request.cookies.set(name, value);
    else request.cookies.delete(name);
  }

  const requestHeaders = new Headers(request.headers);
  let policy: string | null = null;
  if (isPage) {
    const nonce = createNonce();
    const env = getEnv();
    policy = buildPagePolicy({
      nonce,
      supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL,
      isDev: env.NODE_ENV === "development",
    });
    // Next.js reads the nonce from the request's policy and adds it to its own scripts.
    requestHeaders.set(NONCE_HEADER, nonce);
    requestHeaders.set(CSP_HEADER, policy);
  }

  const area = guardedArea(pathname);
  let target: string | null = null;
  if (area && !hasSessionCookie(request.cookies.getAll())) {
    // After the refresh: request.cookies now holds what the page would see, so a refresh that
    // removed an expired session sends the guest to /sign-in here too.
    target = pageRedirect(area, null);
  }
  const response = target
    ? NextResponse.redirect(new URL(target, request.url))
    : NextResponse.next({ request: { headers: requestHeaders } });

  // Downstream: the browser keeps the new cookie for its next request. The cache headers stop a CDN
  // from storing a response that carries someone's session.
  // Raw Set-Cookie headers, not response.cookies.set: that one also tells Next to copy the cookies
  // into the page's own cookie store, which writes a second Set-Cookie without Max-Age, so a removed
  // session came back as an empty cookie. The page already reads the new cookies from the request.
  for (const { name, value, options } of changed) {
    response.headers.append("Set-Cookie", serializeCookieHeader(name, value, options));
  }
  for (const [name, value] of Object.entries(cacheHeaders)) response.headers.set(name, value);
  if (policy) response.headers.set(CSP_HEADER, policy);
  return response;
}

// Pages and API routes (the session refresh needs both). Not build output or public files.
export const config = {
  matcher: ["/((?!_next/static/|_next/image|favicon\\.ico|.*\\..*).*)"],
};
