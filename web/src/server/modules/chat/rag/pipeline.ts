import "server-only";
import {
  gatewayEmbedder,
  expansionEmbedder,
  gatewayLanguageModel,
  gatewayQueryRewriter,
} from "@/server/ai/adapters/gateway";
import { translateQuestion } from "@/server/ai/adapters/translate";
import type { Embedder, LanguageModel } from "@/server/ai/ports";
import { createSearchRepository, type SearchRepository } from "@/server/modules/documents";
import { logger } from "@/server/utils/logger";
import { createBilingualSearchStep } from "./steps/bilingualSearch.step";
import { checkCitationsStep } from "./steps/checkCitations.step";
import { createEmbedQuestionStep } from "./steps/embedQuestion.step";
import { createGenerateStep } from "./steps/generate.step";
import { mergeRrfStep } from "./steps/mergeRrf.step";
import { rerankStep } from "./steps/rerank.step";
import { createRewriteFollowUpStep } from "./steps/rewriteFollowUp.step";
import { rewriteInformalQuestion } from "./steps/rewriteInformal.step";
import { createSearchStep } from "./steps/search.step";
import { sessionStep } from "./steps/session.step";
import { streamStep } from "./steps/stream.step";
import { createThresholdStep, hasRelevantVectorMatch } from "./steps/threshold.step";
import type { RagContext, RagStep } from "./types";

export interface RagPipelineDeps {
  embedder: Embedder;
  getSearchRepository: (ctx: RagContext) => SearchRepository;
  languageModel: LanguageModel;
  /** Optional dedicated rewrite model (defaults to `languageModel`, used by eval to separate rewrite calls). */
  rewriteModel?: LanguageModel;
  /** Rewrite an informal first question once on threshold miss or generate refusal (#416, default true). */
  rewriteOnMiss?: boolean;
  /** Optional timeout override in ms for rewrite calls (defaults to `REWRITE_TIMEOUT_MS`). */
  rewriteTimeoutMs?: number;
}

function searchRepositoryForContext(ctx: RagContext): SearchRepository {
  return createSearchRepository(ctx.session?.accessToken ?? "");
}

/** Build the Appendix G answering steps with caller-supplied AI and repository ports. */
export function createRagSteps(deps: RagPipelineDeps): RagStep[] {
  const rewriteModel = deps.rewriteModel ?? deps.languageModel;
  const rewriteOnMiss = deps.rewriteOnMiss ?? true;
  const embedQuestionStep = createEmbedQuestionStep(deps.embedder);
  const searchStep = createSearchStep(deps.getSearchRepository);

  const retryRetrieval = async (
    ctx: RagContext,
  ): Promise<{ ctx: RagContext; rewritten: boolean }> => {
    const started = performance.now();
    const rewritten = await rewriteInformalQuestion(ctx.question, rewriteModel, {
      timeoutMs: deps.rewriteTimeoutMs,
    });
    const informalRewriteMs = Math.round(performance.now() - started);
    const timedCtx: RagContext = { ...ctx, informalRewriteMs };
    if (rewritten === null) {
      return { ctx: timedCtx, rewritten: false };
    }

    try {
      let retried: RagContext = {
        ...timedCtx,
        rewritten,
        questionEmbedding: undefined,
        vectorMatches: undefined,
        keywordMatches: undefined,
        chunks: [],
      };
      retried = await embedQuestionStep.run(retried);
      retried = await searchStep.run(retried);
      retried = await mergeRrfStep.run(retried);
      retried = await rerankStep.run(retried);
      return { ctx: retried, rewritten: true };
    } catch (error) {
      logger.warn("chat.rewrite_informal_retry_failed", {
        errorName: error instanceof Error ? error.name : "UnknownError",
        questionLength: ctx.question.length,
        rewrittenLength: rewritten.length,
      });
      return { ctx: timedCtx, rewritten: false };
    }
  };

  return [
    sessionStep,
    createRewriteFollowUpStep(rewriteModel, { timeoutMs: deps.rewriteTimeoutMs }),
    embedQuestionStep,
    searchStep,
    mergeRrfStep,
    rerankStep,
    createThresholdStep(
      rewriteOnMiss
        ? async (ctx) => {
            const { ctx: retried } = await retryRetrieval(ctx);
            return retried;
          }
        : undefined,
    ),
    createGenerateStep(
      deps.languageModel,
      rewriteOnMiss
        ? {
            onFallback: async (ctx) => {
              const { ctx: retried, rewritten } = await retryRetrieval(ctx);
              return {
                ctx: retried,
                shouldGenerate: rewritten && hasRelevantVectorMatch(retried),
              };
            },
          }
        : undefined,
    ),
    checkCitationsStep,
    streamStep,
  ];
}

// Pipes and filters: the runner chains the steps in order and times each one.
// A step that sets outcome "not_available" ends the run: the steps after it never run, so no model call.
export const defaultSteps: RagStep[] = createRagSteps({
  embedder: gatewayEmbedder,
  getSearchRepository: searchRepositoryForContext,
  languageModel: gatewayLanguageModel,
});

// This path owns the single rewrite opportunity. Neither legacy retry hook runs here.
export const bilingualSteps: RagStep[] = [
  sessionStep,
  createBilingualSearchStep({
    embedder: gatewayEmbedder,
    expansionEmbedder,
    rewriter: gatewayQueryRewriter,
    repository: (ctx) => createSearchRepository(ctx.session?.accessToken ?? ""),
    translate: translateQuestion,
  }),
  rerankStep,
  createThresholdStep(),
  createGenerateStep(gatewayLanguageModel),
  checkCitationsStep,
  streamStep,
];

export async function runPipeline(
  input: Pick<RagContext, "question" | "history" | "session" | "onDelta" | "signal">,
  steps: RagStep[] = defaultSteps,
): Promise<RagContext> {
  let ctx: RagContext = { ...input, chunks: [], citations: [], timings: {} };
  for (const step of steps) {
    const started = performance.now();
    ctx.signal?.throwIfAborted();
    ctx = await step.run(ctx);
    ctx.timings[step.name] = Math.round(performance.now() - started);
    if (ctx.outcome === "not_available") break;
  }
  return ctx;
}
