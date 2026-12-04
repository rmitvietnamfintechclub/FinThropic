import { NextResponse, type NextRequest } from "next/server";
import { getEnv } from "@/server/config/env";
import { mockRedirect } from "@/server/mock/guard";
import { buildPagePolicy, createNonce, CSP_HEADER, NONCE_HEADER } from "@/server/security/csp";

// Runs before every page. Two jobs, kept apart so the second can be deleted on its own:
// 1. Content Security Policy with a fresh nonce (PBI-011.3). Permanent.
// 2. TEMPORARY mock redirects (ADR 0020, server/mock/config.ts). With the mock off, which is the
//    default and always the case in production, it changes nothing. The real guards belong to the
//    route-group layouts (#126); that PR deletes the mock block below, not this file.

export function proxy(request: NextRequest) {
  const nonce = createNonce();
  const env = getEnv();
  const policy = buildPagePolicy({
    nonce,
    supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL,
    isDev: env.NODE_ENV === "development",
  });

  // --- TEMPORARY mock guard (ADR 0020); delete with #126 ---
  if (MOCK_GUARDED.test(request.nextUrl.pathname)) {
    const target = mockRedirect(request.nextUrl.pathname, request.headers.get("cookie"));
    if (target) return NextResponse.redirect(new URL(target, request.url));
  }
  // --- end of the mock guard ---

  // Next.js reads the nonce from the request's policy and adds it to its own scripts.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(NONCE_HEADER, nonce);
  requestHeaders.set(CSP_HEADER, policy);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set(CSP_HEADER, policy);
  return response;
}

/** TEMPORARY: the pages the mock guard covered before the policy was added (ADR 0020). */
const MOCK_GUARDED = /^\/(chat(\/|$)|admin(\/|$)|consent$)/;

// Every page. Not API routes (their policy is in next.config.ts), build output, or public files.
export const config = {
  matcher: ["/((?!api/|_next/static/|_next/image|favicon\\.ico|.*\\..*).*)"],
};
