import "server-only";
import type { Role } from "@/server/modules/auth";

/** Roles allowed to call POST /api/chat once authenticated via withAuth (#110). */
export const CHAT_ALLOWED_ROLES: Role[] = ["member", "ebmb", "admin"];

export const FALLBACK_REPLY = "I could not find this in the club documents.";

export const FALLBACK_REPLY_VI = "Mình không tìm thấy thông tin này trong tài liệu của CLB.";

export const FALLBACK_REPLIES = [FALLBACK_REPLY, FALLBACK_REPLY_VI] as const;

/** Shown for a conversation saved without a title (#401); save_chat_turn always gives one. */
export const UNTITLED_CONVERSATION = "Untitled conversation";

/**
 * Lowest top vector similarity (cosine similarity, -1 to 1, higher is closer) that still counts as relevant. Below it the pipeline
 * returns FALLBACK_REPLY and never calls the model.
 * Provisional guess: no evaluation has measured it yet. Tune it in PBI-020 and PBI-027 with the
 * retrieval smoke eval.
 */
export const RELEVANCE_THRESHOLD = 0.5;

/**
 * Candidate count per vector query (SQL functions allow 1 to 50). Fetching 30 ensures specific
 * answers beyond rank 20 stay in the candidate pool before reranking down to `RERANKED_CONTEXT_LIMIT`.
 */
export const VECTOR_SEARCH_LIMIT = 30;

/** Candidate count for keyword search (SQL allows 1 to 50). */
export const KEYWORD_SEARCH_LIMIT = 20;

/** Reciprocal Rank Fusion smoothing constant (PBI-009 AC2): score = sum of 1 / (RRF_K + rank). */
export const RRF_K = 60;

/** Maximum post-fusion chunks when no reranker runs, balancing context recall against prompt noise. */
export const MERGED_CONTEXT_LIMIT = 6;

/**
 * Chunks passed to generation after the rerank step: the reranker picks up to 6, the search order fills the rest.
 * 12 is where recall stopped growing in the replay of ADR 0047.
 */
export const RERANKED_CONTEXT_LIMIT = 12;

/** Maximum distinct candidates passed to `rerankStep` before trimming to `RERANKED_CONTEXT_LIMIT`. */
export const RERANK_CANDIDATE_LIMIT = 30;

/** Number of top RRF-ranked chunks guaranteed a slot in the rerank candidate pool before backfilling from vector matches. */
export const RERANK_RRF_QUOTA = 15;

/** Maximum time in milliseconds `createRerankStep` waits before falling back to merged RRF order. */
export const RERANK_TIMEOUT_MS = 5_000;

/**
 * How many earlier conversation turns (user + assistant pairs, i.e. `2 * turns` messages)
 * `createRewriteFollowUpStep` includes when turning a follow-up into a standalone question.
 * Recommendation from #146; benchmark against 1 turn and full history in #148.
 */
export const REWRITE_HISTORY_TURNS = 3;

/**
 * Maximum time in milliseconds `createRewriteFollowUpStep` waits before falling back to the
 * original question so a stalled language model does not block retrieval.
 */
export const REWRITE_TIMEOUT_MS = 5_000;

/** ADR 0040. The rewrite trigger is independent of the answer relevance threshold. */
export const SELECTIVE_REWRITE_COSINE = 0.7;
export const BILINGUAL_RRF_K = 20;
export const RETRIEVAL_WEIGHTS = {
  english: [70, 0, 30, 0],
  bilingual: [70, 0, 22.5, 7.5],
  rewritten: [51, 29, 15, 5],
  shortRewritten: [29, 51, 15, 5],
} as const;
/** Up to this many words the question itself says too little, so its rewrite weighs more (ADR 0048). */
export const SHORT_QUESTION_WORDS = 3;

/** How long saving the telemetry of one answer may take, after the reply was sent (ADR 0046). */
export const TELEMETRY_SAVE_TIMEOUT_MS = 3_000;
