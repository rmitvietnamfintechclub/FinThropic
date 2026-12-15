import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createUserClient } from "@/server/config/supabase";
import type { ProfileRepository, StoredProfile } from "../interfaces/accounts.interface";

/** Builds a client that acts as the signed-in person, so Row Level Security applies. */
export type UserClientFactory = (accessToken: string) => SupabaseClient<Database>;

// Repository: the only layer that talks to the database. No business rules here: role and status
// come back as stored, and the auth service decides what they mean.
// It reads with the caller's own token, never the admin client: this runs on every member request
// (ADR 0005), and the policy profiles_select_own (0003_rls.sql) lets a person read only their own row.
export class SupabaseProfileRepository implements ProfileRepository {
  constructor(private readonly clientFor: UserClientFactory = createUserClient) {}

  async findOwn(accessToken: string, userId: string): Promise<StoredProfile | null> {
    const { data, error } = await this.clientFor(accessToken)
      .from("profiles")
      // consent_at comes in the same read, so the consent check (#108) costs no extra query.
      .select("user_id, role, status, consent_at")
      .eq("user_id", userId)
      // No row is a normal answer (an auth user without a profile), not an error.
      .maybeSingle();
    if (error) throw new Error(`profiles read failed: ${error.message}`);
    if (!data) return null;
    return {
      userId: data.user_id,
      role: data.role,
      status: data.status,
      consentAt: data.consent_at,
    };
  }
}
