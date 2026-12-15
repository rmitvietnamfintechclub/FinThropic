import "server-only";
import { RELEVANCE_THRESHOLD } from "../../constants/chat.constants";
import { fallbackReplyFor, questionLanguage } from "../language";
import type { RagContext, RagStep } from "../types";

/**
 * Relevance check on the top vector similarity, never the RRF score (a rank, not a relevance).
 * Nothing relevant means the fallback reply (in the question's language, #424), and the runner
 * stops so no later step calls the model.
 *
 * Owner: AI/RAG 3. PBI-004, PBI-020, PBI-054.
 */
export const thresholdStep: RagStep = {
  name: "threshold",
  async run(ctx: RagContext): Promise<RagContext> {
    // Check the full vector candidate list when search ran (#85/#84) so shared keyword hits cannot push
    // a high-cosine vector chunk below the cut; fall back to ctx.chunks for pre-#85 callers.
    const candidates = ctx.vectorMatches ?? ctx.chunks;
    if (candidates.some((chunk) => chunk.score >= RELEVANCE_THRESHOLD)) return ctx;
    return {
      ...ctx,
      outcome: "not_available",
      answer: fallbackReplyFor(questionLanguage(ctx.question)),
    };
  },
};
