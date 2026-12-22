import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createAdminClient, createUserClient } from "@/server/config/supabase";
import type { OwnAccountRepository, StoredOwnAccount } from "../interfaces/accounts.interface";
import type { UserClientFactory } from "./profile.repository";

// Repository: the signed-in person's own name and email (#364).
export class SupabaseOwnAccountRepository implements OwnAccountRepository {
  constructor(
    private readonly clientFor: UserClientFactory = createUserClient,
    private readonly adminClient: () => SupabaseClient<Database> = createAdminClient,
  ) {}

  // With the person's own token, so profiles_select_own (0003_rls.sql) allows only their own row.
  // Not part of findOwn (profile.repository.ts): that runs on every request, which needs no name.
  async read(accessToken: string, userId: string): Promise<StoredOwnAccount | null> {
    const { data, error } = await this.clientFor(accessToken)
      .from("profiles")
      .select("name, email")
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw new Error(`profiles read failed: ${error.message}`);
    return data ? { name: data.name, email: data.email } : null;
  }

  // profiles has no update policy, so a person cannot change their row with their own token. This
  // calls rename_own_profile with the secret key: only the secret key may run it, it writes the name
  // and nothing else, and it is given the user id of the session behind withAuth, never one from the
  // request (ADR 0036, 20261222025007_rename_own_profile.sql).
  async rename(userId: string, name: string): Promise<boolean> {
    const { data, error } = await this.adminClient().rpc("rename_own_profile", {
      p_user_id: userId,
      p_name: name,
    });
    if (error) throw new Error(`rename_own_profile failed: ${error.message}`);
    // The saved name, or null when there is no such profile.
    return data !== null;
  }
}
