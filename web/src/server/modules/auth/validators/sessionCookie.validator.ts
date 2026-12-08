import "server-only";
import { combineChunks, parseCookieHeader, stringFromBase64URL } from "@supabase/ssr";
import { z } from "zod";
import { SESSION_COOKIE } from "../constants/auth.constants";

// Reads the access token out of the session cookie that @supabase/ssr writes (#107).
//
// Why not ask @supabase/ssr for the session: its auth.getSession() refreshes an expired token, which
// replaces the refresh token. Here there is no response to save the new one in, so the browser would
// keep a used refresh token and could be signed out. The refresh happens once, in the proxy; this
// only reads. Nothing here decides who is signed in: the token is still checked with Supabase Auth.

/** What @supabase/ssr writes before base64url when cookieEncoding is "base64url", its default. */
const BASE64_PREFIX = "base64-";

/** Only the field we use. The cookie holds more (refresh token, user), which is ignored. */
const storedSessionSchema = z.object({ access_token: z.string().min(1) });

function decode(value: string): unknown {
  const json = value.startsWith(BASE64_PREFIX)
    ? stringFromBase64URL(value.slice(BASE64_PREFIX.length))
    : value;
  return JSON.parse(json);
}

/**
 * The access token from the session cookie, or null when there is no cookie or it cannot be read.
 * A broken cookie is treated as no cookie: the person is simply not signed in.
 */
export async function readSessionCookie(request: Pick<Request, "headers">): Promise<string | null> {
  const header = request.headers.get("cookie");
  if (!header) return null;

  const cookies = new Map<string, string>();
  for (const { name, value } of parseCookieHeader(header)) {
    if (value !== undefined) cookies.set(name, value);
  }

  // Joins finthropic-session, or finthropic-session.0, .1, ... when the session was split.
  const value = await combineChunks(SESSION_COOKIE, (name) => cookies.get(name));
  if (!value) return null;

  try {
    const parsed = storedSessionSchema.safeParse(decode(value));
    return parsed.success ? parsed.data.access_token : null;
  } catch {
    return null;
  }
}

/** `finthropic-session`, or one of its chunks `finthropic-session.0`, `.1` and so on. */
const SESSION_COOKIE_NAME = new RegExp(String.raw`^${SESSION_COOKIE}(\.\d+)?$`);

/**
 * Whether a session cookie is there at all (#126, option b). The proxy uses it to turn guests away
 * from the guarded pages with a real 307 before any rendering starts. Presence only: nothing is
 * decoded and Supabase is not asked, so a cookie that is there but no longer valid passes, and the
 * layout's full check (authService.getSession) sends that person to /sign-in instead.
 */
export function hasSessionCookie(cookies: { name: string; value: string }[]): boolean {
  return cookies.some(({ name, value }) => value !== "" && SESSION_COOKIE_NAME.test(name));
}
