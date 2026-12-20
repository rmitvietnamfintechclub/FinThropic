import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createAdminClient } from "@/server/config/supabase";
import {
  AccountNotFoundError,
  EmailRateLimitError,
  EmailTakenError,
  NotInvitableError,
} from "../errors";
import type { AuthUserRepository } from "../interfaces/accounts.interface";

// Repository: Supabase Auth users, through the admin API. The admin client is allowed here because
// only an Admin's request reaches it (the /api/users routes, behind withRole(["admin"])): PBI-015.1 and
// ADR 0005. It works with self sign-up switched off (supabase/config.toml).
export class SupabaseAuthUserRepository implements AuthUserRepository {
  constructor(private readonly client: () => SupabaseClient<Database> = createAdminClient) {}

  async create(email: string): Promise<string> {
    // createUser refuses any existing email, confirmed or not, so an id returned here is always a new
    // user, which this request may delete again if a later step fails.
    const { data, error } = await this.client().auth.admin.createUser({ email });
    if (error) {
      if (error.code === "email_exists") throw new EmailTakenError();
      throw new Error(`auth.admin.createUser failed: ${error.message}`);
    }
    return data.user.id;
  }

  async sendInvitation(email: string): Promise<void> {
    // The user exists but has not accepted yet, so Supabase sends them the invitation link. Each send
    // makes a new link, and the earlier one stops working (checked on local Supabase, #236).
    const { error } = await this.client().auth.admin.inviteUserByEmail(email);
    if (error) {
      // The person accepted the invitation since we checked: Supabase answers 422 email_exists.
      if (error.code === "email_exists") throw new NotInvitableError();
      if (error.status === 429) throw new EmailRateLimitError();
      throw new Error(`auth.admin.inviteUserByEmail failed: ${error.message}`);
    }
  }

  async invitationAccepted(userId: string): Promise<boolean> {
    // Following the link on /set-password confirms the email, and from then on Supabase refuses to
    // invite that address again. So "accepted" here and Supabase's refusal always agree (#236).
    const { data, error } = await this.client().auth.admin.getUserById(userId);
    if (error) {
      if (error.status === 404) throw new AccountNotFoundError();
      throw new Error(`auth.admin.getUserById failed: ${error.message}`);
    }
    return Boolean(data.user.email_confirmed_at);
  }

  async remove(userId: string): Promise<void> {
    const { error } = await this.client().auth.admin.deleteUser(userId);
    if (error) throw new Error(`auth.admin.deleteUser failed: ${error.message}`);
  }

  async lastSignInAt(userId: string): Promise<string | null> {
    const { data, error } = await this.client().auth.admin.getUserById(userId);
    if (error) {
      // No such auth user is an answer (never signed in), not a failure.
      if (error.status === 404) return null;
      throw new Error(`auth.admin.getUserById failed: ${error.message}`);
    }
    return data.user.last_sign_in_at ?? null;
  }
}
