import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createAdminClient } from "@/server/config/supabase";
import { EmailTakenError } from "../errors";
import type { NewAccount, ProfileWriter, StoredAccount } from "../interfaces/accounts.interface";

/** Postgres: a unique constraint refused the row (profiles_email_key, or the primary key). */
const UNIQUE_VIOLATION = "23505";

// Repository: writes profiles. profiles has no insert policy (0003_rls.sql: accounts are created by
// Admins only), so this uses the admin client, reached only from an Admin's request (ADR 0005).
// Reading your own profile stays in profile.repository.ts, with the caller's token.
export class SupabaseProfileWriter implements ProfileWriter {
  constructor(private readonly client: () => SupabaseClient<Database> = createAdminClient) {}

  async insert(userId: string, account: NewAccount): Promise<StoredAccount> {
    const { data, error } = await this.client()
      .from("profiles")
      .insert({
        user_id: userId,
        name: account.name,
        email: account.email,
        role: account.role,
        semester: account.semester,
      })
      .select("user_id, name, email, role, status, semester, created_at")
      .single();
    if (error) {
      if (error.code === UNIQUE_VIOLATION) throw new EmailTakenError();
      throw new Error(`profiles insert failed: ${error.message}`);
    }
    return {
      id: data.user_id,
      name: data.name,
      email: data.email,
      role: data.role,
      status: data.status,
      semester: data.semester,
      createdAt: data.created_at,
    };
  }
}
