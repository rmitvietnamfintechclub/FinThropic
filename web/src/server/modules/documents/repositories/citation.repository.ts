import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createUserClient } from "@/server/config/supabase";
import type {
  AccessibleChunk,
  CitationRepository,
  DocumentFileType,
  PlaceChunk,
} from "../interfaces/documents.interface";

/** A page or section holds a handful of chunks; this only stops a runaway read. */
export const MAX_PLACE_CHUNKS = 200;

/** Builds a client that acts as the signed-in person, so Row Level Security applies. */
export type UserClientFactory = (accessToken: string) => SupabaseClient<Database>;

interface JoinedDocument {
  name: string;
  file_type: string;
}

function pickDocument(docs: JoinedDocument | JoinedDocument[] | null): JoinedDocument | null {
  if (!docs) return null;
  return Array.isArray(docs) ? (docs[0] ?? null) : docs;
}

function isDocumentFileType(value: string): value is DocumentFileType {
  return value === "pdf" || value === "docx" || value === "xlsx" || value === "csv";
}

// Repository: the only layer that talks to the database. No business rules here.
// Always uses the signed-in person's client (createUserClient), never createAdminClient (ADR 0005),
// so Postgres Row Level Security re-checks live document access and status = 'ready' on every read.
export class SupabaseCitationRepository implements CitationRepository {
  constructor(private readonly clientFor: UserClientFactory = createUserClient) {}

  async findAccessibleChunk(accessToken: string, chunkId: string): Promise<AccessibleChunk | null> {
    if (!accessToken.trim()) return null;

    const { data, error } = await this.clientFor(accessToken)
      .from("chunks")
      .select(
        "document_id, chunk_index, text, page, section, sheet, row, documents!inner(name, file_type)",
      )
      .eq("id", chunkId)
      .maybeSingle();

    if (error) throw new Error(`citation chunk read failed: ${error.message}`);
    if (!data) return null;

    const doc = pickDocument(data.documents);
    if (!doc || !isDocumentFileType(doc.file_type)) return null;

    return {
      documentId: data.document_id,
      chunkIndex: data.chunk_index,
      documentName: doc.name,
      fileType: doc.file_type,
      text: data.text,
      page: data.page,
      section: data.section,
      sheet: data.sheet,
      row: data.row,
    };
  }

  async findPlaceChunks(accessToken: string, of: AccessibleChunk): Promise<PlaceChunk[]> {
    if (!accessToken.trim()) return [];

    // The same place: every location column equal, and a missing one (null) matched with IS NULL,
    // because SQL's `= null` matches nothing. The join keeps Row Level Security on the document.
    let query = this.clientFor(accessToken)
      .from("chunks")
      .select("chunk_index, text, documents!inner(id)")
      .eq("document_id", of.documentId);
    query = of.page === null ? query.is("page", null) : query.eq("page", of.page);
    query = of.section === null ? query.is("section", null) : query.eq("section", of.section);
    query = of.sheet === null ? query.is("sheet", null) : query.eq("sheet", of.sheet);
    query = of.row === null ? query.is("row", null) : query.eq("row", of.row);

    const { data, error } = await query
      .order("chunk_index", { ascending: true })
      .limit(MAX_PLACE_CHUNKS);
    if (error) throw new Error(`citation context read failed: ${error.message}`);
    return (data ?? []).map((row) => ({ chunkIndex: row.chunk_index, text: row.text }));
  }
}
