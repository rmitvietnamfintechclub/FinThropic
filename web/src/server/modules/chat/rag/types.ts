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
  documentName: string;
  text: string;
  page: number | null;
  score: number;
}

/** One ranked match from keyword search (`keywordRank` orders the lexical list only). */
export type KeywordMatch = Omit<RagChunk, "score"> & { keywordRank: number };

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
  rewritten?: string;
  /** The question as a normalized vector (task "query"), set by the embedQuestion step for vector search. */
  questionEmbedding?: number[];
  /** Ranked vector matches produced by the search step before RRF fusion (#85). */
  vectorMatches?: RagChunk[];
  /** Ranked keyword matches produced by the search step before RRF fusion (#85). */
  keywordMatches?: KeywordMatch[];
  chunks: RagChunk[];
  answer?: string;
  /** `number` is the `[n]` marker in the answer; the passage it names is `chunks[number - 1]`. */
  citations: { number: number; chunkId: string; documentName: string; page: number | null }[];
  outcome?: "answered" | "not_available";
  timings: Record<string, number>;
}

export interface RagStep {
  name: string;
  run(ctx: RagContext): Promise<RagContext>;
}
