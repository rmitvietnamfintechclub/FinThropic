import "server-only";
import { parseCookieHeader, serializeCookieHeader } from "@supabase/ssr";
import type { CookieToSet, SessionCookies } from "../interfaces/auth.interface";

/**
 * The cookies of one route request, as SessionCookies for the auth module. Reads see earlier writes,
 * so a second Supabase client in the same request (sign-in, then sign-out of that new session) finds
 * the session the first one wrote. `apply` puts each changed cookie on the response once: the last
 * write wins, so a session that was opened and then ended leaves only its removal.
 */
export function cookieJar(request: Request) {
  const current = new Map<string, string>();
  for (const { name, value } of parseCookieHeader(request.headers.get("cookie") ?? "")) {
    if (value) current.set(name, value);
  }
  const changes = new Map<string, CookieToSet>();
  const cacheHeaders: Record<string, string> = {};

  const cookies: SessionCookies = {
    getAll: () => [...current].map(([name, value]) => ({ name, value })),
    setAll: (written, headers) => {
      for (const cookie of written) {
        changes.set(cookie.name, cookie);
        if (cookie.value && cookie.options.maxAge !== 0) current.set(cookie.name, cookie.value);
        else current.delete(cookie.name);
      }
      Object.assign(cacheHeaders, headers);
    },
  };

  /** Adds the Set-Cookie and cache headers to `response` and returns it. */
  function apply(response: Response): Response {
    for (const { name, value, options } of changes.values()) {
      response.headers.append("Set-Cookie", serializeCookieHeader(name, value, options));
    }
    for (const [name, value] of Object.entries(cacheHeaders)) response.headers.set(name, value);
    return response;
  }

  return { cookies, apply };
}
