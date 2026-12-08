import "server-only";
import { isAuthSessionMissingError, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createUserClient } from "@/server/config/supabase";
import type { SessionRepository } from "../interfaces/auth.interface";

// Repository: asks Supabase Auth who a token belongs to.
// auth.getUser asks the Auth server, which knows about ended sessions (#106 deletes them on deactivation).
// Only decoding the token would accept it until it expires.
export class SupabaseSessionRepository implements SessionRepository {
  constructor(private readonly client: () => SupabaseClient<Database> = () => createUserClient()) {}

  async verifyAccessToken(accessToken: string): Promise<string | null> {
    const { data, error } = await this.client().auth.getUser(accessToken);
    if (error) {
      // 401 or 403 means Auth refused this token (expired, revoked, forged): the caller is not signed in.
      // So does a session that no longer exists (signed out, or ended by #106's deactivation): Auth
      // answers 403 session_not_found, which supabase-js turns into AuthSessionMissingError, status 400.
      // Anything else is our problem, not the caller's: Auth down, the network, or a 429 when Auth
      // throttles us. Throw, so it is a 500 and a valid person is never signed out by a throttle.
      if (error.status === 401 || error.status === 403 || isAuthSessionMissingError(error)) {
        return null;
      }
      throw new Error(`auth.getUser failed: ${error.message}`);
    }
    return data.user?.id ?? null;
  }
}
