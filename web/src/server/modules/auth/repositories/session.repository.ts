import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createUserClient } from "@/server/config/supabase";
import type { SessionRepository } from "../interfaces/auth.interface";

// Repository: asks Supabase Auth who a token belongs to.
// auth.getUser asks the Auth server, which knows about revoked sessions (#106 revokes them on deactivation).
// Only decoding the token would accept it until it expires.
export class SupabaseSessionRepository implements SessionRepository {
  constructor(private readonly client: () => SupabaseClient<Database> = () => createUserClient()) {}

  async verifyAccessToken(accessToken: string): Promise<string | null> {
    const { data, error } = await this.client().auth.getUser(accessToken);
    if (error) {
      // A 4xx means Auth refused this token (expired, revoked, forged): the caller is not signed in.
      // Anything else (Auth down, network) is our outage, not the caller's fault: throw, so it is a 500.
      if (error.status !== undefined && error.status >= 400 && error.status < 500) return null;
      throw new Error(`auth.getUser failed: ${error.message}`);
    }
    return data.user?.id ?? null;
  }
}
