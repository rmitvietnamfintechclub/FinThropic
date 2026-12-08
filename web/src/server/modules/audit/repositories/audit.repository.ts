import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createAdminClient } from "@/server/config/supabase";
import type { AuditEvent, AuditRepository } from "../interfaces/audit.interface";

// Repository: writes audit_logs. It uses the admin client because audit_logs has no insert policy:
// nobody may write the log with their own token, so a person cannot forge or skip an entry (ADR 0005).
export class SupabaseAuditRepository implements AuditRepository {
  constructor(private readonly client: () => SupabaseClient<Database> = createAdminClient) {}

  async insert(event: AuditEvent): Promise<void> {
    const { error } = await this.client()
      .from("audit_logs")
      .insert({
        actor: event.actorId,
        action: event.action,
        target: event.target,
        metadata: event.metadata ?? {},
      });
    if (error) throw new Error(`audit_logs insert failed: ${error.message}`);
  }
}
