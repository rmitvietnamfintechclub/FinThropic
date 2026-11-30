import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fakeWordEmbedder } from "@/server/ai/adapters/fake";
import {
  compareRuns,
  formatComparison,
  loadResultFile,
  resolveResultPath,
  wilsonInterval95,
  type EvalResultFile,
} from "./compare";
import { extractiveFakeLanguageModel, runEvaluation } from "./runner";

function makeRun(overrides: Partial<EvalResultFile> = {}): EvalResultFile {
  return {
    kind: "pipeline-eval",
    commit: "aaaa111122223333444455556666777788889999",
    dirty: false,
    createdAt: "2026-11-30T00:00:00.000Z",
    mode: "gateway",
    models: { embedding: "google:gemini-embedding-001@768", chat: "google:gemini-3.5-flash-lite" },
    chunkCount: 100,
    questionCount: 4,
    answerableCount: 3,
    noAnswerCount: 1,
    metrics: {
      correctAnswers: { correct: 1, evaluable: 3, rate: 1 / 3 },
      correctCitations: { correct: 1, answerable: 3, rate: 1 / 3 },
      correctFallbacks: { correct: 0, noAnswerCount: 1, rate: 0 },
      ranking: {
        answerableCount: 3,
        recallAt: { "@1": 1 / 3, "@5": 2 / 3, "@6": 2 / 3 },
        mrr: 0.5,
      },
      keywordZeroResultRate: { zeroCount: 2, total: 4, rate: 0.5 },
    },
    questions: [
      {
        id: "q-1",
        answerable: true,
        firstHitRank: 1,
        scores: { answerCorrect: true, citationValid: true, fallbackCorrect: null },
      },
      {
        id: "q-2",
        answerable: true,
        firstHitRank: 3,
        scores: { answerCorrect: false, citationValid: false, fallbackCorrect: null },
      },
      {
        id: "q-3",
        answerable: true,
        firstHitRank: null,
        scores: { answerCorrect: false, citationValid: false, fallbackCorrect: null },
      },
      {
        id: "q-4",
        answerable: false,
        firstHitRank: null,
        scores: { answerCorrect: null, citationValid: false, fallbackCorrect: false },
      },
    ],
    ...overrides,
  };
}

describe("eval compare (#102)", () => {
  it("computes exact 95% Wilson intervals (16 of 20 is ~58% to 92%) and edge bounds", () => {
    const ci = wilsonInterval95(16, 20);
    expect(ci).not.toBeNull();
    expect(ci?.low).toBeCloseTo(0.584, 2);
    expect(ci?.high).toBeCloseTo(0.919, 2);

    const zero = wilsonInterval95(0, 10);
    expect(zero?.low).toBe(0);
    expect(zero?.high).toBeGreaterThan(0);

    const full = wilsonInterval95(10, 10);
    expect(full?.low).toBeLessThan(1);
    expect(full?.high).toBe(1);

    expect(wilsonInterval95(0, 0)).toBeNull();
    expect(wilsonInterval95(Number.NaN, 10)).toBeNull();
  });

  it("computes signed deltas, null-rate rows, faithfulness, improvements, and regressions", () => {
    const base = makeRun();
    const candidate = makeRun({
      commit: "bbbb111122223333444455556666777788889999",
      metrics: {
        correctAnswers: { correct: 2, evaluable: 3, rate: 2 / 3 },
        correctCitations: { correct: 2, answerable: 3, rate: 2 / 3 },
        correctFallbacks: { correct: 1, noAnswerCount: 1, rate: 1 },
        ranking: {
          answerableCount: 3,
          recallAt: { "@1": 2 / 3, "@5": 2 / 3, "@6": 2 / 3 },
          mrr: 2 / 3,
        },
        keywordZeroResultRate: { zeroCount: 1, total: 4, rate: 0.25 },
        faithfulness: {
          reviewedAnswers: 2,
          totalCitedSentences: 5,
          supportedSentences: 4,
          score: 0.8,
        },
      },
      questions: [
        {
          id: "q-1",
          answerable: true,
          firstHitRank: 1,
          scores: { answerCorrect: true, citationValid: true, fallbackCorrect: null },
        },
        {
          id: "q-2",
          answerable: true,
          firstHitRank: 1,
          scores: { answerCorrect: true, citationValid: true, fallbackCorrect: null },
        },
        {
          id: "q-3",
          answerable: true,
          firstHitRank: null,
          scores: { answerCorrect: false, citationValid: false, fallbackCorrect: null },
        },
        {
          id: "q-4",
          answerable: false,
          firstHitRank: null,
          scores: { answerCorrect: null, citationValid: false, fallbackCorrect: true },
        },
      ],
    });

    const diff = compareRuns(base, candidate);
    const ansRow = diff.rows.find((r) => r.label === "Correct answers");
    const faithRow = diff.rows.find((r) => r.label === "Faithfulness (manual)");
    expect(ansRow?.delta).toBeCloseTo(1 / 3);
    expect(faithRow?.candidate).toBe(0.8);
    expect(diff.changes.retrievalImproved).toEqual(["q-2"]);
    expect(diff.changes.answerImproved).toEqual(["q-2"]);
    expect(diff.changes.citationImproved).toEqual(["q-2"]);
    expect(diff.changes.fallbackImproved).toEqual(["q-4"]);

    const formatted = formatComparison(diff);
    expect(formatted).toContain("aaaa11112222");
    expect(formatted).toContain("bbbb11112222");
    expect(formatted).toContain("+33.3 pp");
    expect(formatted).toContain("Faithfulness (manual)");

    // Regressions and null rates when runs lack expectedAnswer / no-answer rows
    const regress = compareRuns(
      makeRun({
        metrics: {
          correctAnswers: { correct: 0, evaluable: 0, rate: null },
          correctCitations: { correct: 1, answerable: 1, rate: 1 },
          correctFallbacks: { correct: 0, noAnswerCount: 0, rate: null },
          ranking: { answerableCount: 1, recallAt: { "@1": 1 }, mrr: 1 },
          keywordZeroResultRate: { zeroCount: 0, total: 1, rate: 0 },
          faithfulness: {
            reviewedAnswers: 0,
            totalCitedSentences: 0,
            supportedSentences: 0,
            score: null,
          },
        },
        questions: [
          {
            id: "q-1",
            answerable: true,
            firstHitRank: 1,
            scores: { answerCorrect: true, citationValid: true, fallbackCorrect: true },
          },
        ],
      }),
      makeRun({
        questions: [
          {
            id: "q-1",
            answerable: true,
            firstHitRank: null,
            scores: { answerCorrect: false, citationValid: false, fallbackCorrect: false },
          },
        ],
      }),
    );
    expect(regress.rows.find((r) => r.label === "Faithfulness (manual)")).toBeUndefined();
    expect(regress.changes.retrievalRegressed).toEqual(["q-1"]);
    expect(regress.changes.answerRegressed).toEqual(["q-1"]);
    expect(regress.changes.citationRegressed).toEqual(["q-1"]);
    expect(regress.changes.fallbackRegressed).toEqual(["q-1"]);
  });

  it("parses real runEvaluation output through loadResultFile and compares cleanly", async () => {
    const dir = mkdtempSync(join(tmpdir(), "eval-int-"));
    try {
      const summary = await runEvaluation(
        [
          {
            chunkId: "c1",
            documentName: "handbook.pdf",
            page: 2,
            text: "Membership fee per semester is 50,000 VND.",
          },
        ],
        [
          {
            id: "q-1",
            question: "Membership fee per semester?",
            expectedFacts: ["50,000 VND"],
            gold: { documentName: "handbook.pdf", page: 2 },
          },
        ],
        { embedder: fakeWordEmbedder, languageModel: extractiveFakeLanguageModel },
      );

      const file = join(dir, "111122223333.json");
      writeFileSync(
        file,
        JSON.stringify({
          kind: "pipeline-eval",
          commit: "1111222233334444555566667777888899990000",
          dirty: false,
          createdAt: new Date().toISOString(),
          mode: "fake",
          promptVersion: "answer-v1",
          models: { embedding: "fake-word-hash-v1", chat: "fake-extractive-v1" },
          inputs: { chunks: "c", questions: "q" },
          embeddings: { fromCache: 0, embedded: 2 },
          ...summary,
        }),
      );

      const loaded = loadResultFile(file);
      expect(loaded.questions[0]?.scores.answerCorrect).toBe(true);
      expect(compareRuns(loaded, loaded).changes.answerImproved).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("resolves files safely and rejects directories, empty refs, ambiguous prefixes, and bad JSON", () => {
    const dir = mkdtempSync(join(tmpdir(), "eval-compare-"));
    try {
      const run = makeRun({ commit: "abcdef1234567890abcdef1234567890abcdef12" });
      const file = join(dir, "abcdef123456.json");
      const otherFile = join(dir, "abc999999999.json");
      const badFile = join(dir, "bad.json");
      writeFileSync(file, JSON.stringify(run));
      writeFileSync(otherFile, JSON.stringify(run));
      writeFileSync(badFile, "{not-valid");

      expect(resolveResultPath(file, dir, () => null)).toBe(file);
      // 16-char or 40-char commit id still finds `<12-char>.json` even without git ref resolution
      expect(resolveResultPath("abcdef1234567890", dir, () => null)).toBe(file);
      expect(
        resolveResultPath("HEAD~1", dir, (ref) =>
          ref === "HEAD~1" ? "abcdef1234567890abcdef1234567890abcdef12" : null,
        ),
      ).toBe(file);

      expect(() => resolveResultPath("", dir, () => null)).toThrow("cannot be empty");
      expect(() => resolveResultPath(dir, dir, () => null)).toThrow("No eval result file found");
      expect(() => resolveResultPath("abc", dir, () => null)).toThrow("Ambiguous result prefix");
      expect(() => resolveResultPath("missing-ref", join(dir, "missing"), () => null)).toThrow(
        'No eval result file found for "missing-ref"',
      );
      expect(() => loadResultFile(badFile)).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
