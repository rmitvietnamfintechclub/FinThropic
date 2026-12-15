import "server-only";
import { FALLBACK_REPLY, RELEVANCE_THRESHOLD } from "../../constants/chat.constants";
import type { RagContext, RagStep } from "../types";

export function hasRelevantVectorMatch(ctx: RagContext): boolean {
  // Check the full vector candidate list when search ran (#85/#84) so shared keyword hits cannot push
  // a high-cosine vector chunk below the cut; fall back to ctx.chunks for pre-#85 callers.
  const candidates = ctx.vectorMatches ?? ctx.chunks;
  return candidates.some((chunk) => chunk.score >= RELEVANCE_THRESHOLD);
}

/**
 * Relevance check on the top vector similarity, never the RRF score (a rank, not a relevance).
 * When no vector match reaches the threshold on an unrewritten first question (and at least one
 * candidate exists in the caller's corpus), invokes optional `onMiss` once (#416, PBI-052) before
 * returning the fallback reply.
 *
 * Owner: AI/RAG 3. PBI-004, PBI-020, PBI-052.
 */
export function createThresholdStep(onMiss?: (ctx: RagContext) => Promise<RagContext>): RagStep {
  return {
    name: "threshold",
    async run(ctx: RagContext): Promise<RagContext> {
      if (hasRelevantVectorMatch(ctx)) return ctx;

      const candidates = ctx.vectorMatches ?? ctx.chunks;
      if (
        onMiss &&
        ctx.rewritten === undefined &&
        !ctx.informalRewriteAttempted &&
        candidates.length > 0
      ) {
        const retried = await onMiss({ ...ctx, informalRewriteAttempted: true });
        if (hasRelevantVectorMatch(retried)) return retried;
        return { ...retried, outcome: "not_available", answer: FALLBACK_REPLY };
      }

      return { ...ctx, outcome: "not_available", answer: FALLBACK_REPLY };
    },
  };
}

export const thresholdStep: RagStep = createThresholdStep();
