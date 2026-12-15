import "server-only";
import { RELEVANCE_THRESHOLD } from "../../constants/chat.constants";
import { fallbackReplyFor, questionLanguage } from "../language";
import type { RagContext, RagStep } from "../types";
import { canAttemptInformalRewrite } from "./rewriteInformal.step";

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
 * returning the fallback reply in the question's language (#424, PBI-054).
 *
 * Owner: AI/RAG 3. PBI-004, PBI-020, PBI-052, PBI-054.
 */
export function createThresholdStep(onMiss?: (ctx: RagContext) => Promise<RagContext>): RagStep {
  return {
    name: "threshold",
    async run(ctx: RagContext): Promise<RagContext> {
      if (hasRelevantVectorMatch(ctx)) return ctx;

      const candidates = ctx.vectorMatches ?? ctx.chunks;
      if (onMiss && canAttemptInformalRewrite(ctx) && candidates.length > 0) {
        const retried = await onMiss({ ...ctx, informalRewriteAttempted: true });
        if (hasRelevantVectorMatch(retried)) return retried;
        return {
          ...retried,
          outcome: "not_available",
          answer: fallbackReplyFor(questionLanguage(retried.rewritten ?? retried.question)),
        };
      }

      return {
        ...ctx,
        outcome: "not_available",
        answer: fallbackReplyFor(questionLanguage(ctx.rewritten ?? ctx.question)),
      };
    },
  };
}

export const thresholdStep: RagStep = createThresholdStep();
