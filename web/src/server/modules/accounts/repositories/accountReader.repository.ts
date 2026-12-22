import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createAdminClient } from "@/server/config/supabase";
import type {
  AccountReader,
  ExistingEmailReader,
  StoredAccount,
} from "../interfaces/accounts.interface";

/** Emails asked for in one request, so the address stays short enough. */
const EMAILS_PER_REQUEST = 100;

// Repository: reads anyone's profile, as the server. profiles_select_own (0003_rls.sql) lets a person
// read only their own row, so an Admin's view of other accounts needs the admin client. It is reached
// only from an Admin's request, behind withRole(["admin"]) (ADR 0005). #246 adds the list here.
export class SupabaseAccountReader implements AccountReader, ExistingEmailReader {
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

  async findExisting(emails: string[]): Promise<Set<string>> {
    const found = new Set<string>();
    for (let first = 0; first < emails.length; first += EMAILS_PER_REQUEST) {
      const { data, error } = await this.client()
        .from("profiles")
        .select("email")
        .in("email", emails.slice(first, first + EMAILS_PER_REQUEST));
      if (error) throw new Error(`profiles read failed: ${error.message}`);
      for (const { email } of data) found.add(email);
    }
    return found;
  }
}
