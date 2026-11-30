import "server-only";
import type { Embedder, LanguageModel } from "@/server/ai/ports";
import { createRagSteps, runPipeline, type RagChunk } from "@/server/modules/chat";
import type { SearchRepository } from "@/server/modules/documents";
import { RECALL_AT, TOP_K_SAVED } from "./retrieval/constants";
import { createInMemorySearchRepository } from "./inMemorySearch";
import { matchesGold, type EvalChunkRow, type EvalGold, type EvalQuestionRow } from "./inputs";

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
    page: number;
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

function unescapePassageMarkup(value: string): string {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&gt;", ">")
    .replaceAll("&lt;", "<")
    .replaceAll("&amp;", "&");
}

function queryTerms(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replaceAll("đ", "d")
      .match(/[\p{L}\p{N}]+/gu) ?? [],
  );
}

/**
 * Deterministic zero-cost LanguageModel for `--mode fake` and pipeline tests: selects the best
 * retrieved passage from `buildPrompt()` and quotes its core text with `[n]` so citations and
 * end-to-end eval runs can be verified offline without API calls.
 */
export const extractiveFakeLanguageModel: LanguageModel = {
  async generate({ prompt }) {
    const passageMatches = [
      ...prompt.matchAll(/<passage number="(\d+)"[^>]*>\n([\s\S]*?)\n<\/passage>/g),
    ];
    if (passageMatches.length === 0) {
      return { text: "I could not find this in the club documents.", tokens: 10 };
    }
    const questionMatch = /\nQuestion:\s*([\s\S]+)$/.exec(prompt);
    const qTerms = queryTerms(unescapePassageMarkup(questionMatch?.[1] ?? ""));

    let chosen = {
      number: passageMatches[0][1],
      body: unescapePassageMarkup(passageMatches[0][2]),
      overlap: -1,
    };
    for (const match of passageMatches) {
      const body = unescapePassageMarkup(match[2]);
      const pTerms = queryTerms(body);
      let overlap = 0;
      for (const term of qTerms) {
        if (pTerms.has(term)) overlap += 1;
      }
      if (overlap > chosen.overlap) {
        chosen = { number: match[1], body, overlap };
      }
    }
    const cleaned = chosen.body.replace(/\s+/g, " ").trim();
    return { text: `${cleaned} [${chosen.number}]`, tokens: 20 };
  },
};

function goldHitRank(
  items: readonly Pick<RagChunk, "chunkId" | "documentName" | "page" | "text">[],
  gold: EvalGold | null,
  chunkById: ReadonlyMap<string, EvalChunkRow>,
): number | null {
  if (!gold) return null;
  for (let i = 0; i < items.length; i++) {
    const stored = chunkById.get(items[i].chunkId);
    const candidate = stored ?? {
      documentName: items[i].documentName,
      page: items[i].page,
      section: null,
      sheet: null,
      row: null,
      rowEnd: null,
      text: items[i].text,
    };
    if (matchesGold(candidate, gold)) return i + 1;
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
  let searchRepository = deps.searchRepository;
  if (!searchRepository) {
    const chunkVectors = await deps.embedder.embed(
      chunks.map((chunk) => chunk.embedText ?? chunk.text),
      "document",
    );
    searchRepository = createInMemorySearchRepository(chunks, chunkVectors);
  }

  const steps = createRagSteps({
    embedder: deps.embedder,
    getSearchRepository: () => searchRepository,
    languageModel: deps.languageModel,
  });

  const results: EvalQuestionResult[] = [];
  for (const question of questions) {
    const ctx = await runPipeline({ question: question.question, history: [] }, steps);
    const vectorMatches = ctx.vectorMatches ?? [];
    const keywordMatches = ctx.keywordMatches ?? [];

    const retrievedChunks: EvalRetrievedChunk[] = ctx.chunks
      .slice(0, Math.max(TOP_K_SAVED, ctx.chunks.length))
      .map((chunk) => {
        const stored = chunkById.get(chunk.chunkId);
        const hit =
          question.gold !== null &&
          matchesGold(
            stored ?? {
              documentName: chunk.documentName,
              page: chunk.page,
              section: null,
              sheet: null,
              row: null,
              rowEnd: null,
              text: chunk.text,
            },
            question.gold,
          );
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
        matchesGold(
          stored ?? {
            documentName: citation.documentName,
            page: citation.page,
            section: null,
            sheet: null,
            row: null,
            rowEnd: null,
            text: "",
          },
          question.gold,
        );
      return { ...citation, matchesGold: hit };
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
