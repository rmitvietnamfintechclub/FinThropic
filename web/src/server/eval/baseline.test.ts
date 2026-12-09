import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildBaseline, evalBaselineFileSchema, writeBaselineFile } from "./baseline";

function makePipelineResult(overrides: Record<string, unknown> = {}) {
  return {
    kind: "pipeline-eval",
    commit: "0c679384f68f130aebfd402730d5f8d9770179da",
    dirty: false,
    createdAt: "2026-12-03T08:17:35.530Z",
    mode: "gateway",
    promptVersion: "answer-v1",
    models: {
      embedding: "google:gemini-embedding-001@768",
      chat: "google:gemini-3.5-flash-lite",
    },
    inputs: {
      chunks: "fixtures/private/eval/chunks.jsonl",
      questions: "fixtures/private/eval/tuning/questions.jsonl",
      noAnswerQuestions: "fixtures/private/eval/no-answer/questions.jsonl",
    },
    embeddings: { fromCache: 100, embedded: 2 },
    chunkCount: 250,
    questionCount: 4,
    answerableCount: 3,
    noAnswerCount: 1,
    metrics: {
      correctAnswers: { correct: 1, evaluable: 1, rate: 1 },
      correctCitations: {
        correct: 2,
        answerable: 3,
        rate: 2 / 3,
        validMarkerRate: 1,
        goldCitedRate: 2 / 3,
      },
      correctFallbacks: { correct: 1, noAnswerCount: 1, rate: 1, falseFallbackCount: 0 },
      ranking: {
        answerableCount: 3,
        recallAt: { "@1": 1 / 3, "@5": 2 / 3, "@6": 2 / 3 },
        mrr: 0.4,
      },
      keywordZeroResultRate: {
        zeroCount: 1,
        total: 4,
        rate: 0.25,
        answerableZeroRate: 1 / 3,
        noAnswerZeroRate: 0,
      },
      faithfulness: {
        reviewedAnswers: 0,
        totalCitedSentences: 0,
        supportedSentences: 0,
        score: null,
      },
    },
    questions: [
      {
        id: "q-en-1",
        gold: { documentName: "secret-handbook.pdf", page: 4 },
        answerable: true,
        language: "en",
        typedWithoutDiacritics: false,
        question: "Private question text that must stay out of baseline?",
        firstHitRank: 1,
        top1VectorSimilarity: 0.82,
        keywordResultCount: 3,
        answer: "Private answer citing secret-handbook.pdf [1].",
        scores: {
          answerCorrect: true,
          citationValid: true,
          citesGold: true,
          fallbackCorrect: null,
        },
        timings: { embedQuestion: 20, search: 30, generate: 550 },
      },
      {
        id: "q-vi-1",
        gold: { documentName: "secret-policy.pdf", page: 2 },
        answerable: true,
        language: "vi",
        typedWithoutDiacritics: false,
        question: "Cau hoi co dau bi mat?",
        firstHitRank: 5,
        top1VectorSimilarity: 0.76,
        keywordResultCount: 0,
        scores: {
          answerCorrect: null,
          citationValid: true,
          citesGold: true,
          fallbackCorrect: null,
        },
        timings: { embedQuestion: 10, search: 25, generate: 765 },
      },
      {
        id: "q-vi-2",
        gold: { documentName: "secret-policy.pdf", page: 7 },
        answerable: true,
        language: "vi",
        typedWithoutDiacritics: true,
        question: "Cau hoi khong dau bi mat?",
        firstHitRank: null,
        top1VectorSimilarity: 0.72,
        keywordResultCount: 2,
        scores: {
          answerCorrect: null,
          citationValid: false,
          citesGold: false,
          fallbackCorrect: null,
        },
        timings: { embedQuestion: 15, search: 35, generate: 950 },
      },
      {
        id: "n-1",
        gold: null,
        answerable: false,
        language: "en",
        typedWithoutDiacritics: false,
        question: "Private no-answer question?",
        firstHitRank: null,
        top1VectorSimilarity: 0.61,
        keywordResultCount: 1,
        scores: {
          answerCorrect: null,
          citationValid: false,
          citesGold: false,
          fallbackCorrect: true,
        },
        timings: { embedQuestion: 10, search: 20, generate: 370 },
      },
    ],
    ...overrides,
  };
}

describe("eval baseline (#120)", () => {
  it("builds an aggregate-only baseline and strips inputs, questions, document names, and question prose", () => {
    const baseline = buildBaseline(makePipelineResult());
    expect(evalBaselineFileSchema.safeParse(baseline).success).toBe(true);

    const serialized = JSON.stringify(baseline);
    expect(serialized).not.toContain("secret-handbook.pdf");
    expect(serialized).not.toContain("secret-policy.pdf");
    expect(serialized).not.toContain("Private question text");
    expect(serialized).not.toContain("Private answer");
    expect(serialized).not.toContain('"inputs"');
    expect(serialized).not.toContain('"questions"');

    expect(baseline.kind).toBe("pipeline-eval-baseline");
    expect(baseline.top1.answerable).toEqual({ count: 3, min: 0.72, median: 0.76, max: 0.82 });
    expect(baseline.top1.noAnswer).toEqual({ count: 1, min: 0.61, median: 0.61, max: 0.61 });
    expect(baseline.top1.bestCutoff).toMatchObject({
      misclassified: 0,
      answerableBelow: 0,
      noAnswerAtOrAbove: 0,
    });
    expect(baseline.top1.bestCutoff?.value).toBeCloseTo(0.665, 6);

    expect(baseline.languageBreakdown.en).toEqual({
      count: 1,
      correctCitations: 1,
      citationRate: 1,
      recallAt: { "@1": 1, "@5": 1, "@6": 1 },
      mrr: 1,
      keywordZeroCount: 0,
    });
    expect(baseline.languageBreakdown.viWithDiacritics).toEqual({
      count: 1,
      correctCitations: 1,
      citationRate: 1,
      recallAt: { "@1": 0, "@5": 1, "@6": 1 },
      mrr: 0.2,
      keywordZeroCount: 1,
    });
    expect(baseline.languageBreakdown.viWithoutDiacritics).toEqual({
      count: 1,
      correctCitations: 0,
      citationRate: 0,
      recallAt: { "@1": 0, "@5": 0, "@6": 0 },
      mrr: 0,
      keywordZeroCount: 0,
    });

    // Totals: [400, 600, 800, 1000] -> median=(600+800)/2=700, p95 index=ceil(0.95*4)-1=3 -> 1000
    expect(baseline.latencyMs).toEqual({ min: 400, median: 700, p95: 1000, max: 1000 });
  });

  it("rejects non-pipeline-eval files, count mismatches, and dirty runs unless allowDirty is set", () => {
    expect(() => buildBaseline({ kind: "pipeline-eval-baseline" })).toThrow(
      "Invalid pipeline-eval results input",
    );
    expect(() => buildBaseline(makePipelineResult({ questionCount: 10 }))).toThrow(
      "Question count mismatch",
    );

    const dir = mkdtempSync(join(tmpdir(), "eval-baseline-"));
    try {
      const inputPath = join(dir, "dirty-run.json");
      const outPath = join(dir, "out/baseline.json");
      writeFileSync(inputPath, JSON.stringify(makePipelineResult({ dirty: true })));

      expect(() => writeBaselineFile(inputPath, outPath)).toThrow("dirty result file");

      const written = writeBaselineFile(inputPath, outPath, { allowDirty: true });
      const disk = JSON.parse(readFileSync(outPath, "utf8")) as unknown;
      expect(evalBaselineFileSchema.parse(disk)).toEqual(written);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("preserves extended faithfulness breakdown fields including supportedShare", () => {
    const base = makePipelineResult();
    const raw = makePipelineResult({
      metrics: {
        ...base.metrics,
        faithfulness: {
          reviewedAnswers: 2,
          totalCitedSentences: 5,
          supportedSentences: 4,
          partlySupportedSentences: 1,
          notSupportedSentences: 0,
          supportedShare: 0.8,
          score: 0.8,
        },
      },
    });

    const baseline = buildBaseline(raw);
    expect(baseline.metrics.faithfulness).toEqual({
      reviewedAnswers: 2,
      totalCitedSentences: 5,
      supportedSentences: 4,
      partlySupportedSentences: 1,
      notSupportedSentences: 0,
      supportedShare: 0.8,
      score: 0.8,
    });
  });
});
