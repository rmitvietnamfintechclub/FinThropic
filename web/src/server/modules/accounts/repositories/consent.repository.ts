import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createAdminClient } from "@/server/config/supabase";
import type { ConsentRepository } from "../interfaces/accounts.interface";

// Repository: reads and writes profiles.consent_at (#108). profiles has no update policy
// (0003_rls.sql), so this uses the admin client. It is reached only through POST /api/consent, behind
// withAuth, and always with the user id from that session, so a person can only accept for themselves
// (ADR 0005).
export class SupabaseConsentRepository implements ConsentRepository {
  constructor(private readonly client: () => SupabaseClient<Database> = createAdminClient) {}

  async saveFirst(userId: string, at: string): Promise<string | null> {
    const { data, error } = await this.client()
      .from("profiles")
      .update({ consent_at: at })
      .eq("user_id", userId)
      // Only a row with no consent yet matches, so a saved time is never overwritten, even when two
      // requests race: Postgres runs the two updates one after the other, and the second finds the
      // row already set.
      .is("consent_at", null)
      .select("consent_at")
      .maybeSingle();
    if (error) throw new Error(`profiles consent update failed: ${error.message}`);
    return data?.consent_at ?? null;
  }

  async find(userId: string): Promise<string | null> {
    const { data, error } = await this.client()
      .from("profiles")
      .select("consent_at")
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw new Error(`profiles consent read failed: ${error.message}`);
    return data?.consent_at ?? null;
  }
}
