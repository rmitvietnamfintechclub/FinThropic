import "server-only";
import { ProviderError } from "@/server/ai/errors";
import type { Reranker } from "@/server/ai/ports";
import { logger } from "@/server/utils/logger";
import {
  RERANK_CANDIDATE_LIMIT,
  RERANK_RRF_QUOTA,
  RERANK_TIMEOUT_MS,
  RERANKED_CONTEXT_LIMIT,
} from "../../constants/chat.constants";
import type { RagChunk, RagContext, RagStep } from "../types";
import { withTimeout } from "./rewriteFollowUp.step";
import { hasRelevantVectorMatch } from "./threshold.step";

export type RerankOutcome = "skipped" | "used" | "none" | "fallback" | "timeout";

export interface RerankStepOptions {
  limit?: number;
  timeoutMs?: number;
}

function candidateLocation(chunk: RagChunk): string {
  if (chunk.section) return `${chunk.documentName}, ${chunk.section}`;
  if (chunk.sheet) {
    return typeof chunk.row === "number"
      ? `${chunk.documentName}, ${chunk.sheet} row ${chunk.row}`
      : `${chunk.documentName}, ${chunk.sheet}`;
  }
  if (chunk.page !== null) return `${chunk.documentName}, page ${chunk.page}`;
  return chunk.documentName;
}

function toCandidatePassage(chunk: RagChunk): string {
  return `[${candidateLocation(chunk)}]\n${chunk.text}`;
}

function buildRerankPool(ctx: RagContext, candidateLimit: number): RagChunk[] {
  const seen = new Set<string>();
  const pool: RagChunk[] = [];
  const pushUnique = (chunk: RagChunk) => {
    if (seen.has(chunk.chunkId) || pool.length >= candidateLimit) return;
    seen.add(chunk.chunkId);
    pool.push(chunk);
  };

  for (const chunk of ctx.chunks.slice(0, RERANK_RRF_QUOTA)) {
    pushUnique(chunk);
  }
  const byCosine = [...(ctx.vectorMatches ?? [])].sort((a, b) => b.score - a.score);
  for (const chunk of byCosine) {
    pushUnique(chunk);
  }
  for (const chunk of ctx.chunks.slice(RERANK_RRF_QUOTA)) {
    pushUnique(chunk);
  }
  return pool;
}

function reorderCandidates(
  candidates: readonly RagChunk[],
  ranking: unknown,
  limit: number,
): RagChunk[] | null {
  if (!Array.isArray(ranking) || ranking.length === 0) return null;

  const seen = new Set<number>();
  const scored: { index: number; score: number; position: number }[] = [];
  for (const [position, entry] of ranking.entries()) {
    if (!entry || typeof entry !== "object") return null;
    const { index, score } = entry as { index?: unknown; score?: unknown };
    if (
      typeof index !== "number" ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= candidates.length ||
      seen.has(index) ||
      typeof score !== "number" ||
      !Number.isFinite(score)
    ) {
      return null;
    }
    seen.add(index);
    scored.push({ index, score, position });
  }

  scored.sort((a, b) => b.score - a.score || a.position - b.position);
  const ordered: RagChunk[] = scored.map(({ index }) => candidates[index]);
  for (let index = 0; index < candidates.length && ordered.length < limit; index++) {
    if (!seen.has(index)) ordered.push(candidates[index]);
  }
  return ordered.slice(0, limit);
}

/**
 * Re-score merged candidates with a `Reranker` before slicing down to `limit` (`RERANKED_CONTEXT_LIMIT`).
 * Skips when no reranker is configured, candidate count already fits within `limit`, or no vector
 * candidate meets `RELEVANCE_THRESHOLD`; falls back to merged RRF order on timeout, error, or invalid
 * output, always preserving each chunk's original cosine `score`.
 *
 * Owner: AI/RAG 3. PBI-032.1 (#466).
 */
function buildRerankQuery(ctx: RagContext): string {
  const rewritten = ctx.rewritten?.trim();
  if (rewritten) return rewritten;
  const previous = ctx.previousQuestion?.trim();
  const question = ctx.question.trim();
  const asked = previous
    ? `Previous question: ${previous}\nFollow-up question: ${question}`
    : question;
  const search = ctx.searchQuestion?.trim();
  return search && search !== question ? `${asked}\nSearched as: ${search}` : asked;
}

function buildFallbackChunks(ctx: RagContext, limit: number): RagChunk[] {
  const top = ctx.chunks.slice(0, limit);
  if (top.length === 0 || !ctx.vectorMatches?.length || ctx.chunks.length <= limit) return top;

  let bestVector = ctx.vectorMatches[0];
  for (const candidate of ctx.vectorMatches) {
    if (candidate.score > bestVector.score) bestVector = candidate;
  }
  if (!top.some((chunk) => chunk.chunkId === bestVector.chunkId)) {
    const firstOriginalId = ctx.vectorMatches[0]?.chunkId;
    const slot =
      top.length >= 2 && top[top.length - 1].chunkId === firstOriginalId
        ? top.length - 2
        : top.length - 1;
    const rescued = [...top];
    rescued[slot] = bestVector;
    return rescued;
  }
  return top;
}

export function createRerankStep(
  reranker: Reranker | null | undefined,
  options?: RerankStepOptions,
): RagStep {
  const limit = Math.max(0, options?.limit ?? RERANKED_CONTEXT_LIMIT);
  const timeoutMs = options?.timeoutMs ?? RERANK_TIMEOUT_MS;

  return {
    name: "rerank",
    async run(ctx: RagContext): Promise<RagContext> {
      ctx.signal?.throwIfAborted();
      if (limit === 0 || ctx.chunks.length === 0) {
        return { ...ctx, chunks: [] };
      }

      const fallbackChunks = buildFallbackChunks(ctx, limit);
      const pool = buildRerankPool(ctx, Math.max(limit, RERANK_CANDIDATE_LIMIT));
      if (!reranker || pool.length <= limit || !hasRelevantVectorMatch(ctx)) {
        logger.info("chat.rerank", {
          ran: false,
          outcome: "skipped" satisfies RerankOutcome,
          candidates: pool.length,
          kept: fallbackChunks.length,
        });
        return { ...ctx, chunks: fallbackChunks };
      }

      const query = buildRerankQuery(ctx);
      const passages = pool.map(toCandidatePassage);
      const outcome = await withTimeout(
        reranker.rerank(query, passages, ctx.signal),
        timeoutMs,
        ctx.signal,
      );
      if (outcome.kind === "aborted") {
        ctx.signal?.throwIfAborted();
        return ctx;
      }
      ctx.signal?.throwIfAborted();

      const isProviderTimeout =
        outcome.kind === "error" &&
        outcome.error instanceof ProviderError &&
        outcome.error.kind === "timeout";
      if (outcome.kind === "timeout" || isProviderTimeout) {
        logger.warn("chat.rerank_fallback", {
          ran: true,
          outcome: "timeout" satisfies RerankOutcome,
          reason: "timeout",
          candidates: pool.length,
          kept: fallbackChunks.length,
        });
        return { ...ctx, chunks: fallbackChunks };
      }

      if (outcome.kind === "error") {
        logger.warn("chat.rerank_fallback", {
          ran: true,
          outcome: "fallback" satisfies RerankOutcome,
          reason: "error",
          errorName: outcome.error instanceof Error ? outcome.error.name : "UnknownError",
          candidates: pool.length,
          kept: fallbackChunks.length,
        });
        return { ...ctx, chunks: fallbackChunks };
      }

      if (Array.isArray(outcome.value) && outcome.value.length === 0) {
        // The reranker ran and found no fitting passage: normal for a question the documents do not answer.
        logger.info("chat.rerank", {
          ran: true,
          outcome: "none" satisfies RerankOutcome,
          candidates: pool.length,
          kept: fallbackChunks.length,
        });
        return { ...ctx, chunks: fallbackChunks };
      }

      const reordered = reorderCandidates(pool, outcome.value, limit);
      if (!reordered) {
        logger.warn("chat.rerank_fallback", {
          ran: true,
          outcome: "fallback" satisfies RerankOutcome,
          reason: "invalid",
          candidates: pool.length,
          kept: fallbackChunks.length,
        });
        return { ...ctx, chunks: fallbackChunks };
      }

      logger.info("chat.rerank", {
        ran: true,
        outcome: "used" satisfies RerankOutcome,
        candidates: pool.length,
        kept: reordered.length,
      });
      return { ...ctx, chunks: reordered };
    },
  };
}
