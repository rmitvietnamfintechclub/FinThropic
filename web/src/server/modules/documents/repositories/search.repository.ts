import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createUserClient } from "@/server/config/supabase";
import type {
  ChunkMatch,
  KeywordChunkMatch,
  BilingualSearchRepository,
  SearchOptions,
} from "../interfaces/documents.interface";

function baseMatchFields(row: {
  chunk_id: string;
  document_id: string;
  document_name: string;
  chunk_text: string;
  page: number | null;
  section?: string | null;
  sheet?: string | null;
  row?: number | null;
  version?: string | null;
}) {
  return {
    chunkId: row.chunk_id,
    documentId: row.document_id,
    documentName: row.document_name,
    text: row.chunk_text,
    page: row.page,
    ...(row.section !== undefined && row.section !== null ? { section: row.section } : {}),
    ...(row.sheet !== undefined && row.sheet !== null ? { sheet: row.sheet } : {}),
    ...(row.row !== undefined && row.row !== null ? { row: row.row } : {}),
    ...(row.version ? { version: row.version } : {}),
  };
}

// Repository: the only layer that talks to the database. No business rules here.
// The client must be the signed-in person's (createUserClient): the search functions are
// security invoker, so Row Level Security decides which chunks come back. The admin client
// bypasses it and must never be passed here for a member's question.
export class SupabaseSearchRepository implements BilingualSearchRepository {
  private readonly versions: { include_old?: true };

  constructor(
    private readonly db: SupabaseClient<Database>,
    options: SearchOptions = {},
  ) {
    this.versions = options.includeOld ? { include_old: true } : {};
  }

  async searchVector(embedding: number[], limit: number): Promise<ChunkMatch[]> {
    const { data, error } = await this.db.rpc("search_chunks_vector", {
      // pgvector reads a vector from its text form "[0.1,0.2,...]".
      query_embedding: JSON.stringify(embedding),
      match_count: limit,
      ...this.versions,
    });
    if (error) throw new Error(`search_chunks_vector failed: ${error.message}`);
    return (data ?? []).map((row) => ({ ...baseMatchFields(row), score: row.similarity }));
  }

  async searchBm25(english: string, original: string, limit: number) {
    const { data, error } = await this.db.rpc("search_chunks_bm25", {
      english_query: english,
      original_query: original,
      match_count: limit,
      ...this.versions,
    });
    if (error) throw new Error("BM25 search failed");
    const matches = (arm: string) =>
      (data ?? [])
        .filter((row) => row.arm === arm)
        .map((row) => ({ ...baseMatchFields(row), keywordRank: row.keyword_rank }));
    return { english: matches("en"), original: matches("original") };
  }

  async searchKeyword(query: string, limit: number): Promise<KeywordChunkMatch[]> {
    const { data, error } = await this.db.rpc("search_chunks_keyword", {
      query,
      match_count: limit,
      ...this.versions,
    });
    if (error) throw new Error(`search_chunks_keyword failed: ${error.message}`);
    return (data ?? []).map((row) => ({ ...baseMatchFields(row), keywordRank: row.keyword_rank }));
  }
}

/**
 * Build a search repository authenticated as the signed-in caller so Postgres RLS applies.
 * Fails closed when the access token is blank; never uses createAdminClient().
 */
export function createSearchRepository(
  accessToken: string,
  options?: SearchOptions,
): BilingualSearchRepository {
  const token = accessToken.trim();
  if (!token) {
    throw new Error("search requires a non-empty caller access token");
  }
  return new SupabaseSearchRepository(createUserClient(token), options);
}
