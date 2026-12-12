import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createAdminClient } from "@/server/config/supabase";
import type {
  AuditEvent,
  AuditListFilter,
  AuditRepository,
  StoredAuditEvent,
} from "../interfaces/audit.interface";

const EVENT_COLUMNS =
  "id, actor, actor_name, actor_role, action, target, target_email, metadata, time";

/** PostgREST's answer to a page after the last one ("Requested range not satisfiable"). */
const PAGE_PAST_THE_END = "PGRST103";

/** A name typed by an Admin, matched literally inside a LIKE pattern. */
const escapeLike = (text: string) => text.replace(/[\\%_]/g, (character) => `\\${character}`);

// Repository: reads and writes audit_logs. It uses the admin client because audit_logs has no policy:
// nobody may write the log with their own token, so a person cannot forge or skip an entry, and nobody
// reads it with their own token either. Reads run only behind withRole(["admin"]) (ADR 0005).
// The list reads the view audit_events, which adds the actor's name and role from profiles
// (migration 20261208062711_audit_events_view.sql), so filtering by role or name happens before the
// page is cut and the total is right.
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

  async list(filter: AuditListFilter): Promise<{ events: StoredAuditEvent[]; total: number }> {
    const first = (filter.page - 1) * filter.pageSize;
    const { data, error, count } = await this.filtered(filter, false)
      // Newest first; the id breaks ties so an event never shows on two pages.
      .order("time", { ascending: false })
      .order("id", { ascending: false })
      .range(first, first + filter.pageSize - 1);
    if (error?.code === PAGE_PAST_THE_END) {
      // The screen asked for a page that no longer exists (the filter shrank the list). Answer an
      // empty page with the real total, so it can go back to the last one.
      const counted = await this.filtered(filter, true);
      if (counted.error) throw new Error(`audit_events count failed: ${counted.error.message}`);
      return { events: [], total: counted.count ?? 0 };
    }
    if (error) throw new Error(`audit_events read failed: ${error.message}`);
    return {
      events: (data ?? []).map((row) => ({
        id: row.id,
        actor: row.actor,
        actorName: row.actor_name,
        actorRole: row.actor_role,
        action: row.action,
        target: row.target,
        targetEmail: row.target_email,
        metadata: row.metadata,
        time: row.time,
      })),
      total: count ?? 0,
    };
  }

  /** The events that match the filter, counted; `head` counts without reading any row. */
  private filtered(filter: AuditListFilter, head: boolean) {
    let query = this.client().from("audit_events").select(EVENT_COLUMNS, { count: "exact", head });
    if (filter.actorName) query = query.ilike("actor_name", `%${escapeLike(filter.actorName)}%`);
    if (filter.action) query = query.eq("action", filter.action);
    if (filter.role === "system") query = query.is("actor", null);
    else if (filter.role) query = query.eq("actor_role", filter.role);
    if (filter.since) query = query.gte("time", filter.since);
    if (filter.before) query = query.lt("time", filter.before);
    return query;
  }
}
