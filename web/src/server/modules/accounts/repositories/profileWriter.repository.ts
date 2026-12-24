import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { UserRoleDto } from "@/contracts/accounts.dto";
import type { Database } from "@/server/config/database.types";
import { createAdminClient } from "@/server/config/supabase";
import { EmailTakenError } from "../errors";
import type {
  ChangeRoleOutcome,
  DeactivateOutcome,
  NewAccount,
  ProfileWriter,
  StoredAccount,
} from "../interfaces/accounts.interface";

/** Postgres: a unique constraint refused the row (profiles_email_key, or the primary key). */
const UNIQUE_VIOLATION = "23505";

/** Every word public.deactivate_account can answer (20261208095705_deactivate_account.sql). */
const DEACTIVATE_OUTCOMES: readonly DeactivateOutcome[] = [
  "deactivated",
  "already_deactivated",
  "own_account",
  "not_admin",
  "not_found",
];

/** Every word public.change_account_role can answer (20261222070323_change_account_role.sql). */
const CHANGE_ROLE_OUTCOMES: readonly ChangeRoleOutcome[] = [
  "changed",
  "own_account",
  "not_admin",
  "not_found",
];

function isChangeRoleOutcome(value: unknown): value is ChangeRoleOutcome {
  return CHANGE_ROLE_OUTCOMES.includes(value as ChangeRoleOutcome);
}

function isDeactivateOutcome(value: unknown): value is DeactivateOutcome {
  return DEACTIVATE_OUTCOMES.includes(value as DeactivateOutcome);
}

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

  async deactivate(userId: string, actorId: string): Promise<DeactivateOutcome> {
    // One database function does the status and the sessions together; see the migration for why.
    const { data, error } = await this.client().rpc("deactivate_account", {
      p_user_id: userId,
      p_actor_id: actorId,
    });
    if (error) throw new Error(`deactivate_account failed: ${error.message}`);
    // A word this code does not know means the function changed without this file: fail, never guess.
    if (!isDeactivateOutcome(data)) throw new Error("deactivate_account gave an unknown answer");
    return data;
  }

  // One statement, so no database function (#237). It changes a deactivated profile only, so running it
  // twice, or two Admins at once, changes nothing more.
  async reactivate(userId: string): Promise<void> {
    const { error } = await this.client()
      .from("profiles")
      .update({ status: "active" })
      .eq("user_id", userId)
      .eq("status", "deactivated");
    if (error) throw new Error(`profiles reactivate failed: ${error.message}`);
  }

  async changeRole(userId: string, role: UserRoleDto, actorId: string): Promise<ChangeRoleOutcome> {
    const { data, error } = await this.client().rpc("change_account_role", {
      p_user_id: userId,
      p_role: role,
      p_actor_id: actorId,
    });
    if (error) throw new Error(`change_account_role failed: ${error.message}`);
    if (!isChangeRoleOutcome(data)) throw new Error("change_account_role gave an unknown answer");
    return data;
  }
}
