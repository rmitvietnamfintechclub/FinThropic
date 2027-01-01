import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { RequestStatusDto } from "@/contracts/requests.dto";
import type { Database } from "@/server/config/database.types";
import { createAdminClient } from "@/server/config/supabase";
import { FOREIGN_KEY_VIOLATION, PAGE_PAST_THE_END } from "../constants/requests.constants";
import type {
  DocumentRequest,
  RequestClosing,
  RequestedDocument,
  RequestListFilter,
  RequestRepository,
  Viewer,
} from "../interfaces/requests.interface";

export const REQUEST_COLUMNS =
  "id, question, note, asked_at, created_at, status, taken_at, reason, closed_at, " +
  "requester:profiles!document_requests_requester_fkey(user_id, name), " +
  "handler:profiles!document_requests_handler_fkey(user_id, name), " +
  "document:documents!document_requests_document_id_fkey(id, name, access_level)";

export interface RequestRow {
  id: string;
  question: string;
  note: string | null;
  asked_at: string;
  created_at: string;
  status: RequestStatusDto;
  taken_at: string | null;
  reason: string | null;
  closed_at: string | null;
  requester: { user_id: string; name: string };
  handler: { user_id: string; name: string } | null;
  document: { id: string; name: string; access_level: string } | null;
}

/** A member reads `member` documents only; EBMB and Admin read both levels (docs/PERMISSIONS.md). */
export function mayRead(role: string, accessLevel: string): boolean {
  return accessLevel === "member" || role === "ebmb" || role === "admin";
}

export function toDocumentRequest(row: RequestRow, viewer: Viewer): DocumentRequest {
  const document =
    row.document && mayRead(viewer.role, row.document.access_level)
      ? { id: row.document.id, name: row.document.name }
      : null;
  return {
    id: row.id,
    question: row.question,
    note: row.note,
    askedAt: row.asked_at,
    createdAt: row.created_at,
    status: row.status,
    requester: { id: row.requester.user_id, name: row.requester.name },
    handler: row.handler ? { id: row.handler.user_id, name: row.handler.name } : null,
    takenAt: row.taken_at,
    document,
    reason: row.reason,
    closedAt: row.closed_at,
  };
}

// Repository: users have no write policy on document_requests, and a member cannot read the names in
// profiles, so this uses the admin client. Who sees what is decided in code: the service passes the
// requester for anyone but an Admin, and toDocumentRequest hides a document the reader may not read.
export class SupabaseRequestRepository implements RequestRepository {
  constructor(private readonly client: () => SupabaseClient<Database> = createAdminClient) {}

  async create(userId: string, requestId: string, note: string | null) {
    const { data, error } = await this.client().rpc("create_document_request", {
      p_user_id: userId,
      p_request_id: requestId,
      ...(note === null ? {} : { p_note: note }),
    });
    if (error) throw new Error(`request create failed: ${error.message}`);
    const row = data.at(0);
    return row ? { id: row.id, isNew: row.is_new } : null;
  }

  async find(id: string, viewer: Viewer): Promise<DocumentRequest | null> {
    const { data, error } = await this.client()
      .from("document_requests")
      .select(REQUEST_COLUMNS)
      .eq("id", id)
      .maybeSingle()
      .overrideTypes<RequestRow, { merge: false }>();
    if (error) throw new Error(`request read failed: ${error.message}`);
    return data ? toDocumentRequest(data, viewer) : null;
  }

  async list(filter: RequestListFilter, viewer: Viewer) {
    const first = (filter.page - 1) * filter.pageSize;
    const { data, error, count } = await this.matching(filter, false)
      // Newest first; the id breaks ties so a request never shows on two pages.
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(first, first + filter.pageSize - 1)
      .overrideTypes<RequestRow[], { merge: false }>();
    if (error?.code === PAGE_PAST_THE_END) {
      const counted = await this.matching(filter, true);
      if (counted.error) throw new Error(`requests count failed: ${counted.error.message}`);
      return { items: [], total: counted.count ?? 0 };
    }
    if (error) throw new Error(`requests list failed: ${error.message}`);
    return { items: data.map((row) => toDocumentRequest(row, viewer)), total: count ?? 0 };
  }

  private matching(filter: RequestListFilter, countOnly: boolean) {
    let rows = this.client()
      .from("document_requests")
      .select(REQUEST_COLUMNS, { count: "exact", head: countOnly });
    if (filter.requesterId !== null) rows = rows.eq("requester", filter.requesterId);
    if (filter.status !== null) rows = rows.eq("status", filter.status);
    return rows;
  }

  async take(id: string, adminId: string): Promise<boolean> {
    // One statement: of two Admins who press at once, only the first finds it open (AC3).
    const { data, error } = await this.client()
      .from("document_requests")
      .update({ status: "taken", handler: adminId, taken_at: new Date().toISOString() })
      .eq("id", id)
      .eq("status", "open")
      .select("id");
    if (error) throw new Error(`request take failed: ${error.message}`);
    return (data ?? []).length > 0;
  }

  async close(id: string, adminId: string, closing: RequestClosing) {
    const { data, error } = await this.client()
      .from("document_requests")
      .update({
        status: closing.status,
        document_id: closing.documentId,
        reason: closing.reason,
        closed_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("status", "taken")
      .eq("handler", adminId)
      .select("id");
    if (error?.code === FOREIGN_KEY_VIOLATION) return "no_document" as const;
    if (error) throw new Error(`request close failed: ${error.message}`);
    return (data ?? []).length > 0 ? ("closed" as const) : ("missed" as const);
  }

  async findDocument(documentId: string): Promise<RequestedDocument | null> {
    const { data, error } = await this.client()
      .from("documents")
      .select("id, name, access_level")
      .eq("id", documentId)
      .maybeSingle();
    if (error) throw new Error(`document read failed: ${error.message}`);
    return data ? { id: data.id, name: data.name, accessLevel: data.access_level } : null;
  }

  async roleOf(userId: string): Promise<string | null> {
    const { data, error } = await this.client()
      .from("profiles")
      .select("role")
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw new Error(`profile read failed: ${error.message}`);
    return data?.role ?? null;
  }
}
