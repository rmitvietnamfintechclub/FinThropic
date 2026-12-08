import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createAdminClient } from "@/server/config/supabase";
import { EmailTakenError } from "../errors";
import type { AuthUserRepository } from "../interfaces/accounts.interface";

// Repository: Supabase Auth users, through the admin API. The admin client is allowed here because
// only an Admin's request reaches it (POST /api/users, behind withRole(["admin"])): PBI-015.1 and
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
    // The user exists but has not accepted yet, so Supabase sends them the invitation link.
    const { error } = await this.client().auth.admin.inviteUserByEmail(email);
    if (error) throw new Error(`auth.admin.inviteUserByEmail failed: ${error.message}`);
  }

  async remove(userId: string): Promise<void> {
    const { error } = await this.client().auth.admin.deleteUser(userId);
    if (error) throw new Error(`auth.admin.deleteUser failed: ${error.message}`);
  }
}
