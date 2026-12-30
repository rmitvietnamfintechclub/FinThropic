import "server-only";
import type { Session } from "@/server/modules/auth";
import type { AccessLevel } from "@/server/modules/documents";

/**
 * One retrieved chunk passed to generation and relevance thresholding.
 * `score` is always the cosine similarity `1 - (embedding <=> query)` (higher is closer),
 * or `0` if found only by keyword search; never the raw distance and never the RRF score.
 */
export interface RagChunk {
  chunkId: string;
  /** Parent document id when available, so same-named documents keep distinct section identities (#457). */
  documentId?: string;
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

/** One ranked match from keyword search (`keywordRank` orders the lexical list only). */
export type KeywordMatch = Omit<RagChunk, "score"> & { keywordRank: number };

/** A structured citation tied to a retrieved chunk and formatted by file type (#87). */
export interface RagCitation {
  /** The `[n]` marker in the answer; this entry names its representative chunk (#457). */
  number: number;
  chunkId: string;
  documentName: string;
  page: number | null;
  label?: string;
  section?: string | null;
  sheet?: string | null;
  row?: number | null;
}

export type AnswerBlockKind =
  "paragraph" | "list_item" | "table_header" | "table_row" | "heading" | "code";

/**
 * One Markdown-aware block checked by `checkCitationsStep` (#89).
 * Fact-bearing paragraphs, list items, and table body rows without a valid citation carry
 * `noSource: true` and remain in the answer text (never removed).
 */
export interface AnswerBlock {
  kind: AnswerBlockKind;
  text: string;
  noSource: boolean;
}

/** What flows through the answering pipeline. Each step reads it and returns it with fields added. */
export interface RagContext {
  question: string;
  history: { role: "user" | "assistant"; text: string }[];
  /**
   * Server-verified caller session from the auth door (#110).
   * Carries `accessToken` for `createUserClient(token)`; never log or serialize it.
   */
  session?: Session;
  /** Caller Access Level derived server-side from `session.role` by `sessionStep`. */
  accessLevel?: AccessLevel;
  /** Caller-owned question only, for resolving a reference in bilingual chat. */
  previousQuestion?: string;
  /** The standalone wording the bilingual search used (ADR 0048). Guides the reranker, never replaces the question. */
  searchQuestion?: string;
  rewritten?: string;
  /** True after a single informal-question rewrite attempt (#416) so no request pays twice. */
  informalRewriteAttempted?: boolean;
  /** Duration in ms of the informal-question rewrite call when it ran (#416), reported in eval. */
  informalRewriteMs?: number;
  /** Duration in ms of any rerank call triggered inside `retryRetrieval` (#466), reported in eval. */
  rerankRetryMs?: number;
  /** The question as a normalized vector (task "query"), set by the embedQuestion step for vector search. */
  questionEmbedding?: number[];
  /** Ranked vector matches produced by the search step before RRF fusion (#85). */
  vectorMatches?: RagChunk[];
  /** Ranked keyword matches produced by the search step before RRF fusion (#85). */
  keywordMatches?: KeywordMatch[];
  chunks: RagChunk[];
  answer?: string;
  /** `number` is the `[n]` marker in the answer after section merging and gap-free renumbering (#457). */
  citations: RagCitation[];
  /** Markdown-aware blocks checked for uncited factual claims by `checkCitationsStep` (#89). */
  answerBlocks?: AnswerBlock[];
  outcome?: "answered" | "not_available";
  /** Optional streaming callback invoked with safe, citation-checked text deltas (#405). */
  onDelta?: (text: string) => void;
  /** Optional abort signal propagated to streaming generation when the caller disconnects (#405). */
  signal?: AbortSignal;
  timings: Record<string, number>;
}

export interface RagStep {
  name: string;
  run(ctx: RagContext): Promise<RagContext>;
}
