import "server-only";
import type { CookieOptions } from "@supabase/ssr";

export type Role = "member" | "ebmb" | "admin";

/**
 * The route group a page belongs to (#126): `guest` is `/sign-in`, `member` is `/chat` and
 * `/consent`, `admin` is `/admin/*`.
 */
export type PageArea = "guest" | "member" | "admin" | "consent";

export interface Session {
  userId: string;
  role: Role;
  /** The caller's access token, for createUserClient(token) so Row Level Security applies (#110). Never log it. */
  accessToken: string;
  /**
   * When the person accepted the privacy notice; null until they do (#108). getSession always sets it.
   * Optional only so that code building a session by hand (tests, the eval runner) needn't; a
   * missing value counts as not accepted, so the consent check fails closed.
   */
  consentAt?: string | null;
}

/**
 * Where a session is read from: only the headers are used. An API route passes its `Request`; a page
 * or layout, which has no `Request`, passes `{ headers: await headers() }` (#126).
 */
export type SessionSource = Pick<Request, "headers">;

/** The only door into the auth module. */
export interface AuthService {
  /**
   * The caller's session, or null when the token is missing or invalid, or the account has no active profile.
   * The token comes from an `Authorization: Bearer` header if there is one, otherwise from the session cookie.
   */
  getSession(request: SessionSource): Promise<Session | null>;
}
// The role check lives in one place, the withRole middleware, which every route uses.

export interface SessionRepository {
  /** The user id the access token belongs to, or null when Supabase Auth refuses the token. */
  verifyAccessToken(accessToken: string): Promise<string | null>;
}

/** A cookie to write on the response. An empty value with maxAge 0 removes it. */
export interface CookieToSet {
  name: string;
  value: string;
  options: CookieOptions;
}

/**
 * The cookies of one request, and where to put the ones that change. The caller (the proxy) owns the
 * request and response; the auth module only says what to read and write.
 */
export interface SessionCookies {
  getAll(): { name: string; value: string }[];
  /** `headers` must go on the same response: they stop CDNs caching a response that sets a session. */
  setAll(cookies: CookieToSet[], headers: Record<string, string>): void;
}

/** Keeps the session cookie fresh. Used by the proxy before every page and API route (#107). */
export interface SessionRefresher {
  /**
   * Refreshes the session when its access token has expired or is about to, writing the new cookies
   * through `setAll`. Clears them when the refresh token is no longer valid. Decides nothing about who
   * may do what, and never throws: a failed refresh leaves the cookie as it was.
   */
  refresh(cookies: SessionCookies): Promise<void>;
}

export interface SessionCookieRepository {
  /** Lets Supabase read the session cookie and refresh it if needed. Throws if Supabase fails. */
  refresh(cookies: SessionCookies): Promise<void>;
  /**
   * Signs in with Supabase Auth and writes the session cookie. Null when Auth refuses the email and
   * password, for whatever reason (wrong password, no such email, no password set yet). Throws when
   * Auth cannot answer or throttles us, so that is a 500 and never looks like a wrong password.
   */
  signIn(
    cookies: SessionCookies,
    credentials: { email: string; password: string },
  ): Promise<{ userId: string; accessToken: string } | null>;
  /**
   * Ends the session in the cookie at Supabase Auth (this device only) and removes the cookie. Throws
   * when Auth cannot be reached; the cookie may then still be there.
   */
  signOut(cookies: SessionCookies): Promise<void>;
}

/** How a sign-in ended. Only `signed_in` leaves a session cookie behind. */
export type SignInResult =
  | { kind: "signed_in"; role: Role }
  /** Wrong email or password, or an account that cannot be used (no profile, unknown role). */
  | { kind: "refused" }
  /** The password was right, but an Admin deactivated the account. */
  | { kind: "deactivated" };

/** Sign-in and sign-out for the routes under /api/auth (#107). */
export interface SignInService {
  signIn(
    cookies: SessionCookies,
    credentials: { email: string; password: string },
  ): Promise<SignInResult>;
  /** Always leaves the person signed out on this device, even if Supabase Auth cannot be reached. */
  signOut(cookies: SessionCookies): Promise<void>;
}

// Forgot password (#238) ---------------------------------------------------------

/** A link from an email: a reset link, or an invitation from #105. Both open /set-password. */
export interface PasswordLink {
  /** `token_hash` from the link. */
  tokenHash: string;
  type: "recovery" | "invite";
}

/**
 * How asking Supabase Auth for a reset email ended. Auth accepts an address with no account in the
 * same way and sends nothing, so "accepted" does not mean an email went out.
 */
export type ResetLinkResult =
  | { kind: "accepted" }
  /** Auth answered but sent nothing, for example when it throttles emails. Only for logs. */
  | { kind: "not_sent"; reason: string };

/** The session a checked link opens. Used once, then dropped: it never becomes a cookie. */
export interface LinkSession {
  /**
   * Sets the account's password. "refused" when Auth will not take this password (too short, too
   * long or too weak by its own count); the link is used up by then. Throws when Auth cannot answer.
   */
  setPassword(password: string): Promise<"set" | "refused">;
  /** Ends every session of the account, this one too. Throws when Auth cannot answer. */
  endAllSessions(): Promise<void>;
}

export interface PasswordRepository {
  /**
   * Asks Supabase Auth to email a reset link. Throws only when Auth cannot be reached, which is the
   * same for every address; any answer from Auth is a result.
   */
  sendResetLink(email: string): Promise<ResetLinkResult>;
  /**
   * Checks a link with Supabase Auth. Null when Auth refuses it: expired, already used, or never
   * sent. Throws when Auth cannot answer or throttles us.
   */
  openLink(link: PasswordLink): Promise<LinkSession | null>;
}

/**
 * What setting a password from a link ended with. `password_refused`: the link was good, but Auth
 * would not take the password, and the link cannot be used again.
 */
export type SetPasswordResult = "set" | "invalid_link" | "password_refused";

/** Forgot password and set password, for the routes under /api/auth (#238). */
export interface PasswordService {
  /** Never tells the caller whether the email has an account: it only throws when Auth is down. */
  requestReset(email: string): Promise<void>;
  /** On success every session of the account is ended, so the person signs in again. */
  setPassword(link: PasswordLink, password: string): Promise<SetPasswordResult>;
}

// Change your own password (#363) ------------------------------------------------

export interface OwnPasswordRepository {
  /** Whether this is the password of the account in the session cookie. Throws when Auth cannot answer. */
  isCurrent(cookies: SessionCookies, password: string): Promise<boolean>;
  /** "refused" when Auth will not take this password (too short, too long or too weak by its count). */
  set(cookies: SessionCookies, password: string): Promise<"set" | "refused">;
  /** Ends every session of the account except the one in the cookie. */
  endOtherSessions(cookies: SessionCookies): Promise<void>;
}

export type ChangePasswordResult = "changed" | "wrong_password" | "refused";

export interface OwnPasswordService {
  change(
    cookies: SessionCookies,
    userId: string,
    passwords: { currentPassword: string; newPassword: string },
  ): Promise<ChangePasswordResult>;
}
