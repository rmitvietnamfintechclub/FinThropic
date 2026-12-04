import "server-only";
import { MERGED_CONTEXT_LIMIT, RRF_K } from "../../constants/chat.constants";
import type { KeywordMatch, RagChunk, RagContext, RagStep } from "../types";

export interface MergedChunk {
  chunk: RagChunk;
  rrfScore: number;
}

/**
 * Accumulate 1 / (RRF_K + rank) across one ranked list without mutating inputs.
 * Only the first occurrence of a chunkId within the list contributes.
 */
function addRankedList<T extends { chunkId: string }>(
  entries: Map<string, MergedChunk>,
  matches: readonly T[],
  toChunk: (match: T) => RagChunk,
): void {
  const seen = new Set<string>();
  matches.forEach((match, index) => {
    if (seen.has(match.chunkId)) return;
    seen.add(match.chunkId);

    const contribution = 1 / (RRF_K + index + 1);
    const existing = entries.get(match.chunkId);
    if (existing) {
      existing.rrfScore += contribution;
      return;
    }
    entries.set(match.chunkId, { chunk: toChunk(match), rrfScore: contribution });
  });
}

function findBestVectorMatch(vectorMatches: readonly RagChunk[]): RagChunk | undefined {
  let best: RagChunk | undefined;
  for (const match of vectorMatches) {
    if (!best || match.score > best.score) best = match;
  }
  return best;
}

/**
 * Merge vector and keyword result lists using Reciprocal Rank Fusion (k = 60).
 * Preserves each chunk's cosine similarity (`0` for keyword-only matches) so thresholdStep
 * never confuses rank scores with relevance, and guarantees the best vector match survives
 * the top-`limit` cut so generation always sees the passage that passed thresholdStep.
 */
export function mergeRrf(
  vectorMatches: readonly RagChunk[],
  keywordMatches: readonly KeywordMatch[],
  limit: number = MERGED_CONTEXT_LIMIT,
): MergedChunk[] {
  const entries = new Map<string, MergedChunk>();

  addRankedList(
    entries,
    vectorMatches,
    ({ chunkId, documentName, text, page, section, sheet, row, rowEnd, score }) => ({
      chunkId,
      documentName,
      text,
      page,
      ...(section !== undefined ? { section } : {}),
      ...(sheet !== undefined ? { sheet } : {}),
      ...(row !== undefined ? { row } : {}),
      ...(rowEnd !== undefined ? { rowEnd } : {}),
      score,
    }),
  );
  addRankedList(
    entries,
    keywordMatches,
    ({ chunkId, documentName, text, page, section, sheet, row, rowEnd }) => ({
      chunkId,
      documentName,
      text,
      page,
      ...(section !== undefined ? { section } : {}),
      ...(sheet !== undefined ? { sheet } : {}),
      ...(row !== undefined ? { row } : {}),
      ...(rowEnd !== undefined ? { rowEnd } : {}),
      score: 0,
    }),
  );

  const cap = Math.max(0, limit);
  const top = [...entries.values()]
    .sort(
      (a, b) =>
        b.rrfScore - a.rrfScore ||
        b.chunk.score - a.chunk.score ||
        a.chunk.chunkId.localeCompare(b.chunk.chunkId),
    )
    .slice(0, cap);

  const bestVector = cap > 0 ? findBestVectorMatch(vectorMatches) : undefined;
  if (bestVector && !top.some((entry) => entry.chunk.chunkId === bestVector.chunkId)) {
    const bestEntry = entries.get(bestVector.chunkId);
    if (bestEntry && top.length > 0) {
      top[top.length - 1] = bestEntry;
    }
  }

  return top;
}

/**
 * Merge the two result lists by rank (Reciprocal Rank Fusion) and trim to MERGED_CONTEXT_LIMIT.
 *
 * Owner: AI/RAG 3. PBI-009.2 (#84).
 * When neither vectorMatches nor keywordMatches is set (pre-#85 callers), passes ctx through unchanged.
 */
export const mergeRrfStep: RagStep = {
  name: "mergeRrf",
  async run(ctx: RagContext): Promise<RagContext> {
    if (ctx.vectorMatches === undefined && ctx.keywordMatches === undefined) {
      return ctx;
    }
    const merged = mergeRrf(ctx.vectorMatches ?? [], ctx.keywordMatches ?? []);
    return {
      ...ctx,
      chunks: merged.map((entry) => entry.chunk),
    };
  },
};
