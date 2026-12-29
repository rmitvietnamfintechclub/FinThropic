import "server-only";
import {
  gatewayEmbedder,
  expansionEmbedder,
  gatewayLanguageModel,
  gatewayQueryRewriter,
  gatewayReranker,
} from "@/server/ai/adapters/gateway";
import { translateQuestion } from "@/server/ai/adapters/translate";
import type { Embedder, LanguageModel, Reranker } from "@/server/ai/ports";
import {
  createSearchRepository,
  type BilingualSearchRepository,
  type SearchRepository,
} from "@/server/modules/documents";
import { logger } from "@/server/utils/logger";
import { MERGED_CONTEXT_LIMIT, RERANK_CANDIDATE_LIMIT } from "../constants/chat.constants";
import { createBilingualSearchStep } from "./steps/bilingualSearch.step";
import { checkCitationsStep } from "./steps/checkCitations.step";
import { createEmbedQuestionStep } from "./steps/embedQuestion.step";
import { createGenerateStep } from "./steps/generate.step";
import { createMergeRrfStep } from "./steps/mergeRrf.step";
import { createRerankStep } from "./steps/rerank.step";
import { createRewriteFollowUpStep } from "./steps/rewriteFollowUp.step";
import { rewriteInformalQuestion } from "./steps/rewriteInformal.step";
import { createSearchStep } from "./steps/search.step";
import { sessionStep } from "./steps/session.step";
import { streamStep } from "./steps/stream.step";
import { createThresholdStep, hasRelevantVectorMatch } from "./steps/threshold.step";
import type { RagContext, RagStep } from "./types";
import { wantsOlderVersions } from "./versions";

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
  /** Optional reranker (`null`/omitted merges directly to `MERGED_CONTEXT_LIMIT` without reranking). */
  reranker?: Reranker | null;
  /** Optional timeout override in ms for rerank calls (defaults to `RERANK_TIMEOUT_MS`). */
  rerankTimeoutMs?: number;
}

/** Reads as the signed-in person, current versions only unless the question asks for older ones (#135). */
function searchRepositoryForContext(ctx: RagContext): BilingualSearchRepository {
  return createSearchRepository(ctx.session?.accessToken ?? "", {
    includeOld: wantsOlderVersions(ctx),
  });
}

/** Build the Appendix G answering steps with caller-supplied AI and repository ports. */
export function createRagSteps(deps: RagPipelineDeps): RagStep[] {
  const rewriteModel = deps.rewriteModel ?? deps.languageModel;
  const rewriteOnMiss = deps.rewriteOnMiss ?? true;
  const rerankEnabled = Boolean(deps.reranker);
  const embedQuestionStep = createEmbedQuestionStep(deps.embedder);
  const searchStep = createSearchStep(deps.getSearchRepository);
  const activeMergeRrfStep = createMergeRrfStep(
    rerankEnabled ? RERANK_CANDIDATE_LIMIT : MERGED_CONTEXT_LIMIT,
  );
  const activeRerankStep = createRerankStep(deps.reranker ?? null, {
    timeoutMs: deps.rerankTimeoutMs,
  });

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
      retried = await activeMergeRrfStep.run(retried);
      const rerankStarted = performance.now();
      retried = await activeRerankStep.run(retried);
      const rerankRetryMs =
        (retried.rerankRetryMs ?? 0) + Math.round(performance.now() - rerankStarted);
      return { ctx: { ...retried, rerankRetryMs }, rewritten: true };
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
    activeMergeRrfStep,
    activeRerankStep,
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
  reranker: gatewayReranker,
});

export interface BilingualPipelineDeps {
  embedder: Embedder;
  /** Embeds the rewritten question. It has one attempt, because the search works without it. */
  expansionEmbedder: Embedder;
  queryRewriter: LanguageModel;
  getSearchRepository: (ctx: RagContext) => BilingualSearchRepository;
  translate: (question: string) => Promise<string>;
  languageModel: LanguageModel;
  reranker?: Reranker | null;
}

// This path owns the single rewrite opportunity. Neither legacy retry hook runs here.
export function createBilingualSteps(deps: BilingualPipelineDeps): RagStep[] {
  return [
    sessionStep,
    createBilingualSearchStep({
      embedder: deps.embedder,
      expansionEmbedder: deps.expansionEmbedder,
      rewriter: deps.queryRewriter,
      repository: deps.getSearchRepository,
      translate: deps.translate,
      candidateLimit: deps.reranker ? RERANK_CANDIDATE_LIMIT : MERGED_CONTEXT_LIMIT,
    }),
    createRerankStep(deps.reranker ?? null),
    createThresholdStep(),
    createGenerateStep(deps.languageModel),
    checkCitationsStep,
    streamStep,
  ];
}

export const bilingualSteps: RagStep[] = createBilingualSteps({
  embedder: gatewayEmbedder,
  expansionEmbedder,
  queryRewriter: gatewayQueryRewriter,
  getSearchRepository: searchRepositoryForContext,
  translate: translateQuestion,
  languageModel: gatewayLanguageModel,
  reranker: gatewayReranker,
});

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
