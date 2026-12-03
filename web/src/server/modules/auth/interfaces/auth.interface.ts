import "server-only";
import type { CookieOptions } from "@supabase/ssr";

export type Role = "member" | "ebmb" | "admin";

export interface Session {
  userId: string;
  role: Role;
  /** The caller's access token, for createUserClient(token) so Row Level Security applies (#110). Never log it. */
  accessToken: string;
}

/** The only door into the auth module. */
export interface AuthService {
  /**
   * The caller's session, or null when the token is missing or invalid, or the account has no active profile.
   * The token comes from an `Authorization: Bearer` header if there is one, otherwise from the session cookie.
   */
  getSession(request: Request): Promise<Session | null>;
  /** The session when its role is allowed; throws AuthError (401 or 403) otherwise. */
  requireRole(request: Request, allowed: Role[]): Promise<Session>;
}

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
}
