import "server-only";
import type { Embedder, LanguageModel, Reranker } from "@/server/ai/ports";
import {
  createBilingualSteps,
  createRagSteps,
  runPipeline,
  type RagChunk,
  type RagStep,
} from "@/server/modules/chat";
import type { KeywordChunkMatch, SearchRepository } from "@/server/modules/documents";
import {
  holdsAnswer,
  type EvalChunkRow,
  type EvalGold,
  type EvalQuestionRow,
  type ExpectedFact,
} from "./inputs";
import {
  computeEvalMetrics,
  countCitedSentences,
  scoreAnswerCorrectness,
  scoreAnswerLanguage,
  scoreCitations,
  scoreFallback,
  type EvalMetricsReport,
  type FaithfulnessReview,
} from "./metrics";
import { createSqlEvalSearchRepository, type EvalSearchRepository } from "./sqlSearch";

export { extractiveFakeLanguageModel } from "./fakeModel";

export interface EvalRetrievedChunk {
  chunkId: string;
  documentName: string;
  page: number | null;
  section: string | null;
  sheet: string | null;
  row: number | null;
  score: number;
  matchesGold: boolean;
}

export interface EvalQuestionScores {
  answerCorrect: boolean | null;
  citationValid: boolean;
  citesGold: boolean;
  fallbackCorrect: boolean | null;
  languageMatch?: boolean | null;
}

export interface EvalQuestionResult {
  id: string;
  gold: EvalGold | null;
  answerable: boolean;
  language?: "en" | "vi" | "mixed";
  pairId?: string;
  expectedLanguage?: "en" | "vi";
  typedWithoutDiacritics?: boolean;
  expectedAnswer: string | null;
  expectedFacts: ExpectedFact[];
  rewritten: boolean;
  rewrittenQuestion: string | null;
  modelCalls: number;
  rewriteModelCalls: number;
  generateModelCalls: number;
  rerankModelCalls: number;
  rewriteLatencyMs: number;
  rerankLatencyMs: number;
  totalLatencyMs: number;
  firstHitRank: number | null;
  vectorHitRank: number | null;
  keywordHitRank: number | null;
  vectorResultCount: number;
  keywordResultCount: number;
  top1VectorSimilarity: number;
  outcome: "answered" | "not_available";
  answer: string;
  citations: {
    number: number;
    chunkId: string;
    documentName: string;
    page: number | null;
    matchesGold: boolean;
  }[];
  retrievedChunks: EvalRetrievedChunk[];
  manualCorrect: boolean | null;
  faithfulnessReview: FaithfulnessReview;
  scores: EvalQuestionScores;
  timings: Record<string, number>;
}

export interface EvalRewriteStats {
  rewrittenCount: number;
  totalModelCalls: number;
  rewriteModelCalls: number;
  generateModelCalls: number;
  totalRewriteMs: number;
  avgRewriteMs: number;
  totalDurationMs: number;
  avgDurationMs: number;
}

export interface EvalRerankStats {
  rerankCalls: number;
  totalRerankMs: number;
  avgRerankMs: number;
}

export interface EvalRunSummary {
  chunkCount: number;
  questionCount: number;
  answerableCount: number;
  noAnswerCount: number;
  rewriteEnabled: boolean;
  rewriteStats: EvalRewriteStats;
  rerankEnabled: boolean;
  rerankStats: EvalRerankStats;
  metrics: EvalMetricsReport;
  questions: EvalQuestionResult[];
}

export interface EvalRunnerDeps {
  embedder: Embedder;
  languageModel: LanguageModel;
  reranker?: Reranker;
  searchRepository?: SearchRepository;
  /** Whether to include `rewriteFollowUp` in the RAG pipeline (default: `true`). */
  rewrite?: boolean;
  /** Measure the bilingual search of the live site (ADR 0040); without it, the older hybrid search. */
  bilingual?: {
    queryRewriter: LanguageModel;
    expansionEmbedder: Embedder;
    translate: (question: string) => Promise<string>;
  };
  /** Whether to enable `rerank` when a reranker is provided (default: `true`). */
  rerank?: boolean;
}

function toGoldCandidate(
  item: { chunkId: string; documentName: string; page: number | null; text?: string },
  chunkById: ReadonlyMap<string, EvalChunkRow>,
) {
  return (
    chunkById.get(item.chunkId) ?? {
      documentName: item.documentName,
      page: item.page,
      section: null,
      sheet: null,
      row: null,
      rowEnd: null,
      text: item.text ?? "",
    }
  );
}

function goldHitRank(
  items: readonly Pick<RagChunk, "chunkId" | "documentName" | "page" | "text">[],
  question: Pick<EvalQuestionRow, "gold" | "evidence">,
  chunkById: ReadonlyMap<string, EvalChunkRow>,
): number | null {
  for (let i = 0; i < items.length; i++) {
    if (holdsAnswer(toGoldCandidate(items[i], chunkById), question)) return i + 1;
  }
  return null;
}

export const REWRITE_STEP_NAME = "rewriteFollowUp";
export const GENERATE_STEP_NAME = "generate";

/** Fail fast if a chat step is renamed so `--no-rewrite` and call tracking never silently drift. */
export function assertExpectedRagSteps(
  steps: readonly { name: string }[],
  requiredNames: readonly string[] = [REWRITE_STEP_NAME, GENERATE_STEP_NAME],
): void {
  const present = new Set(steps.map((step) => step.name));
  for (const name of requiredNames) {
    if (!present.has(name)) {
      throw new Error(`Expected RAG step "${name}" in createRagSteps() output`);
    }
  }
}

/**
 * Run every evaluation question through the real `createRagSteps` + `runPipeline` answering
 * pipeline and score retrieval, correctness, citations, fallbacks, and Faithfulness slots.
 */
export async function runEvaluation(
  chunks: EvalChunkRow[],
  questions: EvalQuestionRow[],
  deps: EvalRunnerDeps,
): Promise<EvalRunSummary> {
  const chunkById = new Map(chunks.map((chunk) => [chunk.chunkId, chunk]));
  let ownedRepository: EvalSearchRepository | undefined;
  let searchRepository = deps.searchRepository;
  if (!searchRepository) {
    const chunkVectors = await deps.embedder.embed(
      chunks.map((chunk) => chunk.embedText ?? chunk.text),
      "document",
    );
    ownedRepository = await createSqlEvalSearchRepository(chunks, chunkVectors);
    searchRepository = ownedRepository;
  }

  const activeRepository = searchRepository;
  const rewriteEnabled = deps.rewrite ?? true;
  const rerankEnabled = (deps.rerank ?? true) && deps.reranker !== undefined;
  let activeModelCalls = 0;
  let currentRewriteCalls = 0;
  let currentGenerateCalls = 0;
  let currentRerankCalls = 0;
  const trackModel = (model: LanguageModel, count: () => void): LanguageModel => ({
    async generate(input) {
      activeModelCalls += 1;
      count();
      return model.generate(input);
    },
  });
  const countRewrite = () => {
    currentRewriteCalls += 1;
  };
  const trackedGenerateModel = trackModel(deps.languageModel, () => {
    currentGenerateCalls += 1;
  });
  const trackedReranker: Reranker | undefined =
    rerankEnabled && deps.reranker
      ? {
          async rerank(query, passages) {
            currentRerankCalls += 1;
            return deps.reranker!.rerank(query, passages);
          },
        }
      : undefined;
  let bm25Matches: KeywordChunkMatch[] = [];
  let steps: RagStep[];
  if (deps.bilingual) {
    if (!ownedRepository) throw new Error("bilingual eval needs its own search database");
    const repository = ownedRepository;
    await repository.useBilingual();
    steps = createBilingualSteps({
      embedder: deps.embedder,
      expansionEmbedder: deps.bilingual.expansionEmbedder,
      queryRewriter: rewriteEnabled
        ? trackModel(deps.bilingual.queryRewriter, countRewrite)
        : { generate: async () => ({ text: "", tokens: 0 }) },
      getSearchRepository: () => ({
        searchVector: repository.searchVector,
        searchKeyword: repository.searchKeyword,
        async searchBm25(...query) {
          const lists = await repository.searchBm25(...query);
          bm25Matches = [...lists.english, ...lists.original];
          return lists;
        },
      }),
      translate: deps.bilingual.translate,
      languageModel: trackedGenerateModel,
      reranker: trackedReranker,
    });
  } else {
    const baseSteps = createRagSteps({
      embedder: deps.embedder,
      getSearchRepository: () => activeRepository,
      languageModel: trackedGenerateModel,
      rewriteModel: trackModel(deps.languageModel, countRewrite),
      rewriteOnMiss: rewriteEnabled,
      reranker: trackedReranker,
    });
    assertExpectedRagSteps(baseSteps);
    steps = baseSteps.filter((step) => rewriteEnabled || step.name !== REWRITE_STEP_NAME);
  }

  const evalSession = { userId: "eval", role: "ebmb", accessToken: "eval" } as const;
  const results: EvalQuestionResult[] = [];
  try {
    for (const question of questions) {
      const callsBefore = activeModelCalls;
      currentRewriteCalls = 0;
      currentGenerateCalls = 0;
      currentRerankCalls = 0;
      bm25Matches = [];
      const started = performance.now();
      const ctx = await runPipeline(
        { question: question.question, history: question.history ?? [], session: evalSession },
        steps,
      );
      const totalLatencyMs = Math.round(performance.now() - started);
      const modelCalls = activeModelCalls - callsBefore;
      const vectorMatches = ctx.vectorMatches ?? [];
      const keywordMatches = ctx.keywordMatches ?? bm25Matches;

      const retrievedChunks: EvalRetrievedChunk[] = ctx.chunks.map((chunk) => {
        const stored = chunkById.get(chunk.chunkId);
        const hit = holdsAnswer(toGoldCandidate(chunk, chunkById), question);
        return {
          chunkId: chunk.chunkId,
          documentName: chunk.documentName,
          page: stored ? (stored.page ?? null) : chunk.page,
          section: stored?.section ?? null,
          sheet: stored?.sheet ?? null,
          row: stored?.row ?? null,
          score: chunk.score,
          matchesGold: hit,
        };
      });

      const citations = ctx.citations.map((citation) => {
        const stored = chunkById.get(citation.chunkId);
        const hit = holdsAnswer(toGoldCandidate(citation, chunkById), question);
        return {
          ...citation,
          page: stored ? (stored.page ?? null) : citation.page,
          matchesGold: hit,
        };
      });

      const outcome = ctx.outcome ?? "not_available";
      const answer = ctx.answer ?? "";
      const answerable = question.gold !== null;
      const expectedAnswer = question.expectedAnswer ?? null;
      const expectedFacts = question.expectedFacts ?? [];
      const firstHitRank = goldHitRank(ctx.chunks, question, chunkById);
      const top1VectorSimilarity = vectorMatches[0]?.score ?? 0;

      const citeScore = scoreCitations({
        answerable,
        outcome,
        answer,
        retrievedChunks,
        citations,
      });
      const scores: EvalQuestionScores = {
        answerCorrect: scoreAnswerCorrectness({
          answerable,
          outcome,
          answer,
          expectedAnswer,
          expectedFacts,
          manualCorrect: null,
        }),
        citationValid: citeScore.correct,
        citesGold: citeScore.citesGold,
        fallbackCorrect: scoreFallback({
          answerable,
          category: question.category,
          outcome,
          answer,
          citations,
        }),
        ...(question.expectedLanguage !== undefined
          ? {
              languageMatch: scoreAnswerLanguage({
                answer,
                expectedLanguage: question.expectedLanguage,
                retrievedChunks,
              }),
            }
          : {}),
      };

      results.push({
        id: question.id,
        gold: question.gold,
        answerable,
        ...(question.category !== undefined ? { category: question.category } : {}),
        language: question.language,
        ...(question.pairId !== undefined ? { pairId: question.pairId } : {}),
        ...(question.expectedLanguage !== undefined
          ? { expectedLanguage: question.expectedLanguage }
          : {}),
        typedWithoutDiacritics: question.typedWithoutDiacritics,
        expectedAnswer,
        expectedFacts,
        rewritten: ctx.rewritten !== undefined,
        rewrittenQuestion: ctx.rewritten ?? null,
        modelCalls,
        rewriteModelCalls: currentRewriteCalls,
        generateModelCalls: currentGenerateCalls,
        rerankModelCalls: currentRerankCalls,
        rewriteLatencyMs: (ctx.timings.rewriteFollowUp ?? 0) + (ctx.informalRewriteMs ?? 0),
        rerankLatencyMs: (ctx.timings.rerank ?? 0) + (ctx.rerankRetryMs ?? 0),
        totalLatencyMs,
        firstHitRank,
        vectorHitRank: goldHitRank(vectorMatches, question, chunkById),
        keywordHitRank: goldHitRank(keywordMatches, question, chunkById),
        vectorResultCount: vectorMatches.length,
        keywordResultCount: keywordMatches.length,
        top1VectorSimilarity,
        outcome,
        answer,
        citations,
        retrievedChunks,
        manualCorrect: null,
        faithfulnessReview: {
          citedSentences: countCitedSentences(answer, outcome),
          supportedSentences: null,
        },
        scores,
        timings: ctx.timings,
      });
    }
  } finally {
    await ownedRepository?.close();
  }

  const metrics = computeEvalMetrics(results);
  const count = results.length;
  const totalRewriteMs = results.reduce((sum, r) => sum + r.rewriteLatencyMs, 0);
  const totalDurationMs = results.reduce((sum, r) => sum + r.totalLatencyMs, 0);
  const totalRerankMs = results.reduce((sum, r) => sum + r.rerankLatencyMs, 0);
  const rewriteStats: EvalRewriteStats = {
    rewrittenCount: results.filter((r) => r.rewritten).length,
    totalModelCalls: results.reduce((sum, r) => sum + r.modelCalls, 0),
    rewriteModelCalls: results.reduce((sum, r) => sum + r.rewriteModelCalls, 0),
    generateModelCalls: results.reduce((sum, r) => sum + r.generateModelCalls, 0),
    totalRewriteMs,
    avgRewriteMs: count === 0 ? 0 : Math.round(totalRewriteMs / count),
    totalDurationMs,
    avgDurationMs: count === 0 ? 0 : Math.round(totalDurationMs / count),
  };
  const rerankStats: EvalRerankStats = {
    rerankCalls: results.reduce((sum, r) => sum + r.rerankModelCalls, 0),
    totalRerankMs,
    avgRerankMs: count === 0 ? 0 : Math.round(totalRerankMs / count),
  };

  return {
    chunkCount: chunks.length,
    questionCount: count,
    answerableCount: metrics.ranking.answerableCount,
    noAnswerCount: count - metrics.ranking.answerableCount,
    rewriteEnabled,
    rewriteStats,
    rerankEnabled,
    rerankStats,
    metrics,
    questions: results,
  };
}
