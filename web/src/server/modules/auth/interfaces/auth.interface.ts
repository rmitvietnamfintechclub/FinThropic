import "server-only";
import type { CookieOptions } from "@supabase/ssr";

export type Role = "member" | "ebmb" | "admin";

/**
 * The route group a page belongs to (#126): `guest` is `/sign-in`, `member` is `/chat` and
 * `/consent`, `admin` is `/admin/*`.
 */
export type PageArea = "guest" | "member" | "admin";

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
