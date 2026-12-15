import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createAdminClient } from "@/server/config/supabase";
import type { ConsentRepository } from "../interfaces/accounts.interface";

// Repository: saves profiles.consent_at (#108). profiles has no update policy (0003_rls.sql), so a
// person cannot change their own profile with their own token. This calls record_consent with the
// secret key: only the secret key may run it, and it is given the user id of the session behind
// withAuth, never one from the request, so a person can only accept for themselves (ADR 0036).
export class SupabaseConsentRepository implements ConsentRepository {
  constructor(private readonly client: () => SupabaseClient<Database> = createAdminClient) {}

  async recordFirst(userId: string, at: string): Promise<string | null> {
    // The function writes only while no time is saved, so the first acceptance is kept even when
    // two requests race, and returns the time it kept (20261215061715_record_consent.sql).
    const { data, error } = await this.client().rpc("record_consent", {
      p_user_id: userId,
      p_at: at,
    });
    if (error) throw new Error(`record_consent failed: ${error.message}`);
    return data ?? null;
  }
}
