import "server-only";
import { gatewayEmbedder, gatewayLanguageModel } from "@/server/ai/adapters/gateway";
import type { Embedder, LanguageModel } from "@/server/ai/ports";
import { createSearchRepository, type SearchRepository } from "@/server/modules/documents";
import { checkCitationsStep } from "./steps/checkCitations.step";
import { createEmbedQuestionStep } from "./steps/embedQuestion.step";
import { createGenerateStep } from "./steps/generate.step";
import { mergeRrfStep } from "./steps/mergeRrf.step";
import { rerankStep } from "./steps/rerank.step";
import { createRewriteFollowUpStep } from "./steps/rewriteFollowUp.step";
import { createSearchStep } from "./steps/search.step";
import { sessionStep } from "./steps/session.step";
import { streamStep } from "./steps/stream.step";
import { thresholdStep } from "./steps/threshold.step";
import type { RagContext, RagStep } from "./types";

export interface RagPipelineDeps {
  embedder: Embedder;
  getSearchRepository: (ctx: RagContext) => SearchRepository;
  languageModel: LanguageModel;
}

function searchRepositoryForContext(ctx: RagContext): SearchRepository {
  return createSearchRepository(ctx.session?.accessToken ?? "");
}

/** Build the Appendix G answering steps with caller-supplied AI and repository ports. */
export function createRagSteps(deps: RagPipelineDeps): RagStep[] {
  return [
    sessionStep,
    createRewriteFollowUpStep(deps.languageModel),
    createEmbedQuestionStep(deps.embedder),
    createSearchStep(deps.getSearchRepository),
    mergeRrfStep,
    rerankStep,
    thresholdStep,
    createGenerateStep(deps.languageModel),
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

export async function runPipeline(
  input: Pick<RagContext, "question" | "history" | "session" | "onDelta" | "signal">,
  steps: RagStep[] = defaultSteps,
): Promise<RagContext> {
  let ctx: RagContext = { ...input, chunks: [], citations: [], timings: {} };
  for (const step of steps) {
    const started = performance.now();
    ctx = await step.run(ctx);
    ctx.timings[step.name] = Math.round(performance.now() - started);
    if (ctx.outcome === "not_available") break;
  }
  return ctx;
}
