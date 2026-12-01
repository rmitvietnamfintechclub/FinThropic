import "server-only";

export const FALLBACK_REPLY = "I could not find this in the club documents.";

/**
 * Lowest top vector similarity (cosine similarity, -1 to 1, higher is closer) that still counts as relevant. Below it the pipeline
 * returns FALLBACK_REPLY and never calls the model.
 * Provisional guess: no evaluation has measured it yet. Tune it in PBI-020 and PBI-027 with the
 * retrieval smoke eval.
 */
export const RELEVANCE_THRESHOLD = 0.5;

/**
 * Candidate count per branch (SQL functions allow 1 to 50). Fetching 20 from vector and keyword
 * gives RRF enough rank intersection before `mergeRrfStep` slices down to `MERGED_CONTEXT_LIMIT`.
 */
export const VECTOR_SEARCH_LIMIT = 20;

/** Candidate count for keyword search (matches `VECTOR_SEARCH_LIMIT`, SQL allows 1 to 50). */
export const KEYWORD_SEARCH_LIMIT = 20;

/** Reciprocal Rank Fusion smoothing constant (PBI-009 AC2): score = sum of 1 / (RRF_K + rank). */
export const RRF_K = 60;

/** Maximum post-fusion chunks passed to generation, balancing context recall against prompt noise. */
export const MERGED_CONTEXT_LIMIT = 6;
