import { serializeCookieHeader } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { mockRedirect } from "@/server/mock/guard";
import { type CookieToSet, sessionRefresher } from "@/server/modules/auth";

// Runs before every page and API route (see the matcher below). Two jobs:
// 1. Keep the session cookie fresh (#107). Access tokens last an hour, and a page cannot write
//    cookies, so the refresh has to happen here. It only refreshes: who may see what is still
//    decided by withAuth and withRole in each route (and the page guards of #126).
// 2. TEMPORARY: the mock redirects (see server/mock/config.ts). With the mock off, the default and
//    always the case in production, they change nothing. #126 replaces them with real page guards.

/** The pages the mock guards. */
const MOCK_GUARDED = /^\/(chat|admin|consent)(\/|$)/;

/** Sign-in and sign-out write the session themselves; a refresh here would race with them. */
const WRITES_ITS_OWN_SESSION = /^\/api\/auth\//;

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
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

  // Upstream: the page or route of THIS request reads the new token, not the expired one.
  for (const { name, value } of changed) {
    if (value) request.cookies.set(name, value);
    else request.cookies.delete(name);
  }

  const target = MOCK_GUARDED.test(pathname)
    ? mockRedirect(pathname, request.headers.get("cookie"))
    : null;
  const response = target
    ? NextResponse.redirect(new URL(target, request.url))
    : NextResponse.next({ request: { headers: request.headers } });

  // Downstream: the browser keeps the new cookie for its next request. The cache headers stop a CDN
  // from storing a response that carries someone's session.
  // Raw Set-Cookie headers, not response.cookies.set: that one also tells Next to copy the cookies
  // into the page's own cookie store, which writes a second Set-Cookie without Max-Age, so a removed
  // session came back as an empty cookie. The page already reads the new cookies from the request.
  for (const { name, value, options } of changed) {
    response.headers.append("Set-Cookie", serializeCookieHeader(name, value, options));
  }
  for (const [name, value] of Object.entries(cacheHeaders)) response.headers.set(name, value);
  return response;
}

export const config = {
  // Everything except Next.js build files and images, which never need a session.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
