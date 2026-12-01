import "server-only";
import type { Embedder, LanguageModel } from "@/server/ai/ports";
import { createRagSteps, runPipeline, type RagChunk } from "@/server/modules/chat";
import type { SearchRepository } from "@/server/modules/documents";
import { matchesGold, type EvalChunkRow, type EvalGold, type EvalQuestionRow } from "./inputs";
import { RECALL_AT } from "./retrieval/constants";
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

export interface EvalQuestionResult {
  id: string;
  gold: EvalGold | null;
  answerable: boolean;
  language?: "en" | "vi" | "mixed";
  typedWithoutDiacritics?: boolean;
  expectedAnswer: string | null;
  expectedFacts: string[];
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
  timings: Record<string, number>;
}

export interface EvalRunSummary {
  chunkCount: number;
  questionCount: number;
  answerableCount: number;
  noAnswerCount: number;
  retrievalSummary: {
    recallAt: Record<string, number>;
    mrr: number;
    keywordZeroResultRate: number;
  };
  questions: EvalQuestionResult[];
}

export interface EvalRunnerDeps {
  embedder: Embedder;
  languageModel: LanguageModel;
  searchRepository?: SearchRepository;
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
  gold: EvalGold | null,
  chunkById: ReadonlyMap<string, EvalChunkRow>,
): number | null {
  if (!gold) return null;
  for (let i = 0; i < items.length; i++) {
    if (matchesGold(toGoldCandidate(items[i], chunkById), gold)) return i + 1;
  }
  return null;
}

/**
 * Run every evaluation question through the real `createRagSteps` + `runPipeline` answering
 * pipeline and record retrieved chunks, answers, citations, timings, and per-location gold hits.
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
  const steps = createRagSteps({
    embedder: deps.embedder,
    getSearchRepository: () => activeRepository,
    languageModel: deps.languageModel,
  });

  const results: EvalQuestionResult[] = [];
  try {
    for (const question of questions) {
      const ctx = await runPipeline({ question: question.question, history: [] }, steps);
      const vectorMatches = ctx.vectorMatches ?? [];
      const keywordMatches = ctx.keywordMatches ?? [];

      const retrievedChunks: EvalRetrievedChunk[] = ctx.chunks.map((chunk) => {
        const stored = chunkById.get(chunk.chunkId);
        const hit =
          question.gold !== null && matchesGold(toGoldCandidate(chunk, chunkById), question.gold);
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
        const hit =
          question.gold !== null &&
          matchesGold(toGoldCandidate(citation, chunkById), question.gold);
        return {
          ...citation,
          page: stored ? (stored.page ?? null) : citation.page,
          matchesGold: hit,
        };
      });

      results.push({
        id: question.id,
        gold: question.gold,
        answerable: question.gold !== null,
        language: question.language,
        typedWithoutDiacritics: question.typedWithoutDiacritics,
        expectedAnswer: question.expectedAnswer ?? null,
        expectedFacts: question.expectedFacts ?? [],
        firstHitRank: goldHitRank(ctx.chunks, question.gold, chunkById),
        vectorHitRank: goldHitRank(vectorMatches, question.gold, chunkById),
        keywordHitRank: goldHitRank(keywordMatches, question.gold, chunkById),
        vectorResultCount: vectorMatches.length,
        keywordResultCount: keywordMatches.length,
        top1VectorSimilarity: vectorMatches[0]?.score ?? 0,
        outcome: ctx.outcome ?? "not_available",
        answer: ctx.answer ?? "",
        citations,
        retrievedChunks,
        timings: ctx.timings,
      });
    }
  } finally {
    await ownedRepository?.close();
  }

  const answerable = results.filter((r) => r.answerable);
  const answerableCount = answerable.length;
  const share = (hits: number, denom: number) => (denom === 0 ? 0 : hits / denom);
  const recallAt: Record<string, number> = {};
  for (const k of RECALL_AT) {
    recallAt[`@${k}`] = share(
      answerable.filter((r) => r.firstHitRank !== null && r.firstHitRank <= k).length,
      answerableCount,
    );
  }
  const mrr = share(
    answerable.reduce((sum, r) => sum + (r.firstHitRank === null ? 0 : 1 / r.firstHitRank), 0),
    answerableCount,
  );
  const keywordZeroResultRate = share(
    results.filter((r) => r.keywordResultCount === 0).length,
    results.length,
  );

  return {
    chunkCount: chunks.length,
    questionCount: results.length,
    answerableCount,
    noAnswerCount: results.length - answerableCount,
    retrievalSummary: { recallAt, mrr, keywordZeroResultRate },
    questions: results,
  };
}
