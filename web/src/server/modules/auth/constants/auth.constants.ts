import "server-only";

export const ROLES = ["member", "ebmb", "admin"] as const;

/**
 * The name of the session cookie (#107). Passed to @supabase/ssr as `cookieOptions.name` wherever the
 * session is written (sign-in, the refresh in the proxy), and read back by `readSessionCookie`. A long
 * session is split into chunks named `finthropic-session.0`, `finthropic-session.1` and so on.
 */
export const SESSION_COOKIE = "finthropic-session";
