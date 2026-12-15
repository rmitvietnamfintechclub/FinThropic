import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createAdminClient } from "@/server/config/supabase";
import type { AccountReader, StoredAccount } from "../interfaces/accounts.interface";

// Repository: reads anyone's profile, as the server. profiles_select_own (0003_rls.sql) lets a person
// read only their own row, so an Admin's view of other accounts needs the admin client. It is reached
// only from an Admin's request, behind withRole(["admin"]) (ADR 0005). #246 adds the list here.
export class SupabaseAccountReader implements AccountReader {
  constructor(private readonly client: () => SupabaseClient<Database> = createAdminClient) {}

  async findById(userId: string): Promise<StoredAccount | null> {
    const { data, error } = await this.client()
      .from("profiles")
      .select("user_id, name, email, role, status, semester, created_at")
      .eq("user_id", userId)
      // No row is a normal answer (the id is wrong or gone), not an error.
      .maybeSingle();
    if (error) throw new Error(`profiles read failed: ${error.message}`);
    if (!data) return null;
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
