import "server-only";
import type { BatchRequestDto, DocumentQueryDto } from "@/contracts/documents.dto";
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
  /** The effective date or academic year of the document, when it has one (#135). */
  version?: string | null;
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
  /** The effective date or academic year of the document, when it has one (#135). */
  version?: string | null;
  keywordRank: number;
}

export interface BilingualSearchRepository extends SearchRepository {
  searchBm25(
    english: string,
    original: string,
    limit: number,
  ): Promise<{
    english: KeywordChunkMatch[];
    original: KeywordChunkMatch[];
  }>;
}

export interface SearchOptions {
  /** Also find versions that a newer document replaced (#135). Default: current versions only. */
  includeOld?: boolean;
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

// Batch upload (PBI-021.1, #128) ------------------------------------------------------------------

/** One file of a new batch, as the service plans it before anything is written. */
export interface PlannedDocument {
  id: string;
  /** The name people see, as sent. */
  name: string;
  fileType: DocumentFileType;
  /** `<id>/<ASCII name>` in the private `documents` bucket (models/storage.model.ts). */
  storagePath: string;
  supersedesId: string | null;
}

export interface NewBatchRows {
  adminId: string;
  accessLevel: AccessLevel;
  academicYear: string | null;
  effectiveDate: string | null;
  documents: PlannedDocument[];
}

/** Writes batches and their documents, and signs uploads. Admin client: reached only from an Admin's request. */
export interface UploadRepository {
  /** A one-time URL the browser PUTs the file to, straight into Storage (Vercel's 4.5 MB body limit). */
  signUpload(storagePath: string): Promise<string>;
  /** The upload_batches row and one `uploading` documents row per file, all or nothing. Returns the batch id. */
  createBatch(rows: NewBatchRows): Promise<string>;
  /** The name of a current document with the same name, level and size, or null (#130). */
  findSameFile(name: string, size: number, level: AccessLevel): Promise<string | null>;
}

export interface CreatedBatch {
  batchId: string;
  files: {
    name: string;
    documentId: string | null;
    uploadUrl: string | null;
    /** The document this file copies (#130): it gets no row and no URL. */
    duplicateOf: string | null;
  }[];
}

export interface UploadService {
  createBatch(adminId: string, input: BatchRequestDto): Promise<CreatedBatch>;
}

// Indexing: hand files to the worker and read how far it is (#129, #130) ---------------------------

export interface BatchFile {
  documentId: string;
  status: DocumentStatus;
  error: string | null;
  storagePath: string;
}

/** Admin client: reached only from an Admin's request. */
export interface IndexingRepository {
  /** The files of a batch, or null when there is no such batch. */
  batchFiles(batchId: string): Promise<BatchFile[] | null>;
  findFile(documentId: string): Promise<BatchFile | null>;
  /** Whether the browser's upload reached Storage. */
  hasArrived(storagePath: string): Promise<boolean>;
  /** Moves the documents that are still `from` into the worker's queue. Returns how many moved. */
  queue(documentIds: string[], from: DocumentStatus): Promise<number>;
}

/** Starts the Python worker. It never throws: the worker also looks at the queue on a schedule. */
export interface WorkerStarter {
  start(): Promise<void>;
}

export type QueueResult = "queued" | "not_found" | "conflict";

export interface IndexingService {
  /** Queues every file of the batch that arrived. `conflict`: none did, so there is nothing to index. */
  confirmUpload(batchId: string): Promise<QueueResult>;
  status(batchId: string): Promise<BatchFile[] | null>;
  /** Indexes one failed document again. `conflict`: it is not failed, or its file is not in Storage. */
  retry(documentId: string): Promise<QueueResult>;
}

// Delete a document (PBI-022.1, #132) ------------------------------------------------------------

/** What deleting needs to know about a document, read before it is gone. */
export interface DocumentToRemove {
  id: string;
  name: string;
  accessLevel: AccessLevel;
  /** A Storage key in the private bucket, or a Drive marker (ADR 0038) with no object behind it. */
  storagePath: string;
}

/** Admin client: reached only from an Admin's request. */
export interface DocumentRemovalRepository {
  find(documentId: string): Promise<DocumentToRemove | null>;
  /** Deletes the row; its chunks go with it (on delete cascade). False when it was already gone. */
  deleteRow(documentId: string): Promise<boolean>;
  removeObject(storagePath: string): Promise<void>;
}

export interface DocumentRemovalService {
  /** False when there is no such document. */
  remove(adminId: string, documentId: string): Promise<boolean>;
}

// Change who may read a document (PBI-022.2, #133) ------------------------------------------------

/** Admin client: reached only from an Admin's request. */
export interface DocumentLevelRepository {
  find(documentId: string): Promise<ListedDocument | null>;
  /** The document after the change; null when there is no such document. */
  changeLevel(documentId: string, level: AccessLevel): Promise<ListedDocument | null>;
}

export interface DocumentLevelService {
  /** The document after the change; null when there is no such document. */
  reclassify(
    adminId: string,
    documentId: string,
    level: AccessLevel,
  ): Promise<ListedDocument | null>;
}

// List documents for the Admin (#494) ------------------------------------------------------------

/** A document as the Admin list shows it. Text columns stay plain until the DTO checks them. */
export interface ListedDocument {
  id: string;
  name: string;
  fileType: string;
  accessLevel: string;
  status: string;
  /** The owner's name. */
  owner: string;
  error: string | null;
  createdAt: string;
  academicYear: string | null;
  effectiveDate: string | null;
  isCurrent: boolean;
  supersedes: { id: string; name: string } | null;
}

/** Admin client: reached only from an Admin's request. */
export interface DocumentListRepository {
  /** One page of the documents that match, newest first, and how many match in all. */
  list(query: DocumentQueryDto): Promise<{ items: ListedDocument[]; total: number }>;
}

export interface DocumentPage {
  items: ListedDocument[];
  page: number;
  pageSize: number;
  total: number;
}

export interface DocumentListService {
  list(query: DocumentQueryDto): Promise<DocumentPage>;
}
