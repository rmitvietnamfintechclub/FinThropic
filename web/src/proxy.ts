import { serializeCookieHeader } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getEnv } from "@/server/config/env";
import { mockRedirect } from "@/server/mock/guard";
import { type CookieToSet, sessionRefresher } from "@/server/modules/auth";
import { buildPagePolicy, createNonce, CSP_HEADER, NONCE_HEADER } from "@/server/security/csp";

// Runs before every page and API route (see the matcher below). Three jobs:
// 1. Keep the session cookie fresh (#107). Access tokens last an hour, and a page cannot write
//    cookies, so the refresh has to happen here. It only refreshes: who may see what is still
//    decided by withAuth and withRole in each route, and by the route-group layouts of #126 for
//    pages.
// 2. Content Security Policy with a fresh nonce (PBI-011.3), on pages only. Permanent. API routes
//    keep the policy from next.config.ts.
// 3. TEMPORARY: the mock redirects (ADR 0020, see server/mock/config.ts). The mock signs people in
//    with its own cookie, not a Supabase session, so while it is on, the layouts of #126 step aside
//    and this decides. With the mock off, the default and always the case in production, it changes
//    nothing and the layouts guard the pages.

/** TEMPORARY: the pages the mock guards (ADR 0020). */
const MOCK_GUARDED = /^\/(chat(\/|$)|admin(\/|$)|consent$)/;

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

  // --- TEMPORARY mock guard (ADR 0020); delete with server/mock/ ---
  const target = MOCK_GUARDED.test(pathname)
    ? mockRedirect(pathname, request.headers.get("cookie"))
    : null;
  // --- end of the mock guard ---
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
