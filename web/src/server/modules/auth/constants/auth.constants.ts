import "server-only";

export const ROLES = ["member", "ebmb", "admin"] as const;

/**
 * The pages the route guards send people to (#126). Each is the entry page of one route group:
 * `(guest)`, `(member)` and `(admin)`.
 */
export const PAGE_PATHS = {
  signIn: "/sign-in",
  chat: "/chat",
  admin: "/admin",
  consent: "/consent",
} as const;

/**
 * The name of the session cookie (#107). Passed to @supabase/ssr as `cookieOptions.name` wherever the
 * session is written (sign-in, the refresh in the proxy), and read back by `readSessionCookie`. A long
 * session is split into chunks named `finthropic-session.0`, `finthropic-session.1` and so on.
 */
export const SESSION_COOKIE = "finthropic-session";

/**
 * How the session cookie is written. @supabase/ssr defaults to `httpOnly: false` so its browser client
 * can read the cookie; this app never uses that client, so page scripts never see the token.
 * `SameSite=Lax` keeps the cookie off POSTs from other sites. `Secure` everywhere but local http.
 */
export function sessionCookieOptions(production: boolean) {
  return {
    name: SESSION_COOKIE,
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: production,
  } as const;
}

/**
 * Sign-in attempts allowed (#107). Per IP and email: stops guessing one person's password, and someone
 * on another network cannot lock them out. Per IP: stops trying many emails, kept loose because a
 * campus network puts many people behind one address. A successful sign-in does not count.
 */
export const SIGN_IN_LIMITS = {
  perIpAndEmail: { limit: 5, windowSeconds: 15 * 60 },
  perIp: { limit: 30, windowSeconds: 15 * 60 },
} as const;

/**
 * Reset-link requests allowed (#238). Each one can send an email, and Supabase Auth sends only a few
 * an hour for the whole project, so these are tighter than sign-in's. Per IP and email: stops
 * filling one person's inbox. Per IP: stops asking for many emails. Every request counts, because
 * the answer is the same whether or not an email was sent.
 */
export const FORGOT_PASSWORD_LIMITS = {
  perIpAndEmail: { limit: 3, windowSeconds: 15 * 60 },
  perIp: { limit: 10, windowSeconds: 15 * 60 },
} as const;

/**
 * Set-password attempts allowed per IP (#238). A link's token cannot be guessed; this stops one
 * caller using up Supabase Auth's limit on link checks, which counts this server for everyone.
 */
export const SET_PASSWORD_LIMITS = {
  perIp: { limit: 10, windowSeconds: 15 * 60 },
} as const;

/**
 * Tries at changing your own password (#363), per account: stops guessing the current password on an
 * unlocked screen. A successful change does not count.
 */
export const CHANGE_PASSWORD_LIMIT = { limit: 5, windowSeconds: 15 * 60 } as const;
