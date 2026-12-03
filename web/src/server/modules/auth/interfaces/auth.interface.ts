import "server-only";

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
