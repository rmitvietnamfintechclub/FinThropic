import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DocumentQueryDto } from "@/contracts/documents.dto";
import type { Database } from "@/server/config/database.types";
import { createAdminClient } from "@/server/config/supabase";
import type { DocumentListRepository, ListedDocument } from "../interfaces/documents.interface";

/** PostgREST's answer to a page after the last one ("Requested range not satisfiable"). */
const PAGE_PAST_THE_END = "PGRST103";

/** What toListedDocument needs, also read back after a level change (documentLevel.repository.ts). */
export const DOCUMENT_COLUMNS =
  "id, name, file_type, access_level, status, error, created_at, academic_year, effective_date, " +
  "is_current, owner:profiles!documents_owner_fkey(name), supersedes:supersedes_id(id, name)";

export interface DocumentRow {
  id: string;
  name: string;
  file_type: string;
  access_level: string;
  status: string;
  error: string | null;
  created_at: string;
  academic_year: string | null;
  effective_date: string | null;
  is_current: boolean;
  owner: { name: string };
  supersedes: { id: string; name: string } | null;
}

// Repository: Row Level Security shows people only documents that are ready (0005), so the Admin's
// list, with the failed and waiting ones, uses the admin client. It is reached only from an Admin's
// request (withRole(["admin"]), ADR 0005).
export class SupabaseDocumentListRepository implements DocumentListRepository {
  constructor(private readonly client: () => SupabaseClient<Database> = createAdminClient) {}

  async list(query: DocumentQueryDto): Promise<{ items: ListedDocument[]; total: number }> {
    const first = (query.page - 1) * query.pageSize;
    const { data, error, count } = await this.matching(query, false)
      // Newest first; the id breaks ties so a document never shows on two pages.
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(first, first + query.pageSize - 1)
      .overrideTypes<DocumentRow[], { merge: false }>();
    if (error?.code === PAGE_PAST_THE_END) {
      const counted = await this.matching(query, true);
      if (counted.error) throw new Error(`documents count failed: ${counted.error.message}`);
      return { items: [], total: counted.count ?? 0 };
    }
    if (error) throw new Error(`documents list failed: ${error.message}`);
    return { items: data.map(toListedDocument), total: count ?? 0 };
  }

  private matching(query: DocumentQueryDto, countOnly: boolean) {
    let rows = this.client()
      .from("documents")
      .select(DOCUMENT_COLUMNS, { count: "exact", head: countOnly });
    const search = query.search.trim();
    // %, _ and \ typed by the Admin are plain characters.
    // shortcut: PostgREST reads a typed * as "anything", so it matches more names, never fewer; use a
    // database function with strpos (like list_accounts) if that ever matters.
    if (search) rows = rows.ilike("name", `%${search.replace(/[\\%_]/g, "\\$&")}%`);
    if (query.status) rows = rows.eq("status", query.status);
    if (query.accessLevel) rows = rows.eq("access_level", query.accessLevel);
    if (query.versions === "current") rows = rows.eq("is_current", true);
    return rows;
  }
}

export function toListedDocument(row: DocumentRow): ListedDocument {
  return {
    id: row.id,
    name: row.name,
    fileType: row.file_type,
    accessLevel: row.access_level,
    status: row.status,
    owner: row.owner.name,
    error: row.error,
    createdAt: row.created_at,
    academicYear: row.academic_year,
    effectiveDate: row.effective_date,
    isCurrent: row.is_current,
    supersedes: row.supersedes,
  };
}
