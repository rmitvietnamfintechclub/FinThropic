import "server-only";
import type { Session } from "@/server/modules/auth";

export type AccessLevel = "member" | "ebmb";
export type DocumentStatus = "uploading" | "processing" | "ready" | "failed";
export type DocumentFileType = "pdf" | "docx" | "xlsx" | "csv";

export interface DocumentsService {
  createBatch(
    files: { name: string; size: number }[],
    level: AccessLevel,
  ): Promise<{ batchId: string }>;
  reclassify(documentId: string, level: AccessLevel): Promise<void>;
  remove(documentId: string): Promise<void>;
  /** Search follows the access level of the signed-in person. Used by the chat module. */
  searchChunks(input: { embedding: number[]; text: string; limit: number }): Promise<ChunkMatch[]>;
}

/**
 * One chunk found by search. `score` is the cosine similarity to the question
 * (`1 - distance`, higher is closer), the number the relevance threshold uses.
 */
export interface ChunkMatch {
  chunkId: string;
  documentId: string;
  documentName: string;
  text: string;
  page: number | null;
  section?: string | null;
  sheet?: string | null;
  row?: number | null;
  rowEnd?: number | null;
  score: number;
}

/**
 * One chunk found by keyword search. `keywordRank` (`ts_rank_cd`) orders the lexical list only;
 * it is not a cosine similarity and must never be compared against the relevance threshold.
 */
export interface KeywordChunkMatch {
  chunkId: string;
  documentId: string;
  documentName: string;
  text: string;
  page: number | null;
  section?: string | null;
  sheet?: string | null;
  row?: number | null;
  rowEnd?: number | null;
  keywordRank: number;
}

/** Search queries. Give it the signed-in person's client, so Row Level Security picks the level. */
export interface SearchRepository {
  /** Nearest chunks first; at most `limit` (1 to 50). */
  searchVector(embedding: number[], limit: number): Promise<ChunkMatch[]>;
  /** Best lexical matches first; at most `limit` (1 to 50). */
  searchKeyword(query: string, limit: number): Promise<KeywordChunkMatch[]>;
}

export type CitationPlace =
  | { type: "pdf"; page: number }
  | { type: "docx"; section: string }
  | { type: "xlsx"; sheet: string; row: number }
  | { type: "csv"; row: number };

/**
 * The text of the cited chunk's page, section or sheet block, joined from its chunks in order with
 * the repeated overlap removed, and where the passage sits in it (#408). `passageStart` and
 * `passageEnd` are UTF-16 offsets, as JavaScript's `slice` counts.
 */
export interface CitationContext {
  text: string;
  passageStart: number;
  passageEnd: number;
}

export type CitationSource =
  | { available: false }
  | {
      available: true;
      documentName: string;
      place: CitationPlace;
      passage: string;
      /** Left out when the neighbours cannot be read; the passage alone is still shown. */
      context?: CitationContext;
    };

/**
 * One chunk row readable under the caller's live Postgres Row Level Security policies, joined
 * with its parent document's display name and file type.
 */
export interface AccessibleChunk {
  documentId: string;
  chunkIndex: number;
  documentName: string;
  fileType: DocumentFileType;
  text: string;
  page: number | null;
  section: string | null;
  sheet: string | null;
  row: number | null;
}

/**
 * Citation reads. Always queries with the caller's own access token (createUserClient),
 * never the admin client, so Row Level Security re-checks live access on every request.
 */
export interface CitationRepository {
  findAccessibleChunk(accessToken: string, chunkId: string): Promise<AccessibleChunk | null>;
  /**
   * Every chunk of the same document and the same place (page, section, sheet and row all equal,
   * null equal to null), in order, read with the caller's token: the cited chunk's neighbours.
   */
  findPlaceChunks(accessToken: string, of: AccessibleChunk): Promise<PlaceChunk[]>;
}

export interface PlaceChunk {
  chunkIndex: number;
  text: string;
}

/** Re-checks the caller's live access when a citation is opened (#112). */
export interface CitationService {
  open(chunkId: string, session: Session): Promise<CitationSource>;
}
