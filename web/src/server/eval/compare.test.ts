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
import { resolveOutputPath } from "./run";
import { extractiveFakeLanguageModel, runEvaluation } from "./runner";

function makeRun(overrides: Partial<EvalResultFile> = {}): EvalResultFile {
  return {
    kind: "pipeline-eval",
    commit: "aaaa111122223333444455556666777788889999",
    dirty: false,
    createdAt: "2026-11-30T00:00:00.000Z",
    mode: "gateway",
    search: "hybrid",
    promptVersion: "answer-v1",
    models: { embedding: "google:gemini-embedding-001@768", chat: "google:gemini-3.5-flash-lite" },
    inputs: {
      chunks: "fixtures/private/eval/chunks.jsonl",
      questions: "fixtures/private/eval/tuning/questions.jsonl",
    },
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

  it("computes signed deltas, both 95% Wilson CIs, direction, faithfulness, and per-question deltas", () => {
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
          supportedShare: 0.8,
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
    expect(diff.changes?.retrievalImproved).toEqual(["q-2"]);
    expect(diff.changes?.answerImproved).toEqual(["q-2"]);
    expect(diff.changes?.citationImproved).toEqual(["q-2"]);
    expect(diff.changes?.fallbackImproved).toEqual(["q-4"]);

    const formatted = formatComparison(diff);
    expect(formatted).toContain("aaaa11112222");
    expect(formatted).toContain("bbbb11112222");
    expect(formatted).toContain("base 95% CI");
    expect(formatted).toContain("cand 95% CI");
    // KW zero-result dropped (lowerIsBetter => better) while Recall@1 improved (higher => better).
    expect(formatted).toMatch(
      /KW zero-result rate\s+50\.0%.*\[15%, 85%\].*25\.0%.*\[5%, 70%\].*-25\.0 pp\s+better/,
    );
    expect(formatted).toContain("+33.3 pp  better");
    expect(formatted).toContain("Faithfulness (manual)");

    // Regressions and null rates when runs have same 1 question without no-answer rows
    const singleQuestionBase = makeRun({
      chunkCount: 100,
      questionCount: 1,
      answerableCount: 1,
      noAnswerCount: 0,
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
    });
    const singleQuestionCand = makeRun({
      questionCount: 1,
      answerableCount: 1,
      noAnswerCount: 0,
      metrics: {
        correctAnswers: { correct: 0, evaluable: 0, rate: null },
        correctCitations: { correct: 0, answerable: 1, rate: 0 },
        correctFallbacks: { correct: 0, noAnswerCount: 0, rate: null },
        ranking: { answerableCount: 1, recallAt: { "@1": 0 }, mrr: 0 },
        keywordZeroResultRate: { zeroCount: 1, total: 1, rate: 1 },
      },
      questions: [
        {
          id: "q-1",
          answerable: true,
          firstHitRank: null,
          scores: { answerCorrect: false, citationValid: false, fallbackCorrect: false },
        },
      ],
    });

    const regress = compareRuns(singleQuestionBase, singleQuestionCand);
    expect(regress.rows.find((r) => r.label === "Faithfulness (manual)")).toBeUndefined();
    expect(regress.changes?.retrievalRegressed).toEqual(["q-1"]);
    expect(regress.changes?.answerRegressed).toEqual(["q-1"]);
    expect(regress.changes?.citationRegressed).toEqual(["q-1"]);
    expect(regress.changes?.fallbackRegressed).toEqual(["q-1"]);
    const regressText = formatComparison(regress);
    expect(regressText).toMatch(/Correct answers\s+n\/a.*n\/a\s+n\/a/);
    expect(regressText).toMatch(/Recall@1\s+100\.0%.*0\.0%.*-100\.0 pp\s+worse/);
    expect(regressText).toMatch(/KW zero-result rate\s+0\.0%.*100\.0%.*\+100\.0 pp\s+worse/);

    const baseNullCandMeasured = compareRuns(
      singleQuestionBase,
      makeRun({
        questionCount: 1,
        answerableCount: 1,
        noAnswerCount: 0,
        metrics: {
          ...singleQuestionCand.metrics,
          correctAnswers: { correct: 1, evaluable: 1, rate: 1 },
        },
        questions: singleQuestionCand.questions,
      }),
    );
    expect(formatComparison(baseNullCandMeasured)).toMatch(
      /Correct answers\s+n\/a.*100\.0%.*n\/a\s+n\/a/,
    );
  });

  it("refuses differing question ID sets even with allowMismatch, and flags metadata mismatches cleanly", () => {
    const base = makeRun();
    const subset = makeRun({
      questions: base.questions.slice(0, 2),
      questionCount: 2,
    });

    expect(() => compareRuns(base, subset)).toThrow("different question sets");
    expect(() => compareRuns(base, subset, { allowMismatch: true })).toThrow(
      "different question sets",
    );

    const changedSetup = makeRun({
      dirty: true,
      mode: "fake",
      search: "hybrid",
      promptVersion: "answer-v2",
      models: { embedding: "fake-word-hash-v1", chat: "fake-extractive-v1" },
      inputs: {
        chunks: "fixtures/private/eval/chunks-t300.jsonl",
        questions: "fixtures/private/eval/tuning/questions.jsonl",
      },
      chunkCount: 120,
    });

    expect(() => compareRuns(base, changedSetup)).toThrow("not directly comparable");

    const allowed = compareRuns(base, changedSetup, { allowMismatch: true });
    expect(allowed.differences.map((d) => d.field)).toEqual([
      "mode",
      "models.embedding",
      "models.chat",
      "promptVersion",
      "inputs.chunks",
      "chunkCount",
    ]);
    const formatted = formatComparison(allowed);
    expect(formatted).toContain("+dirty");
    expect(formatted).toContain("Differences / warnings:");
    expect(formatted).toContain("promptVersion    answer-v1 -> answer-v2");
    expect(formatted).toContain("chunkCount       100 -> 120");
    expect(formatted).toContain("dirty            base=false -> cand=true");
  });

  it("prevents silent overwrites by auto-suffixing default paths and refusing explicit --out without --force", () => {
    const dir = mkdtempSync(join(tmpdir(), "eval-out-"));
    try {
      const def = join(dir, "abcdef123456.json");
      expect(resolveOutputPath(def, undefined, false)).toBe(def);

      writeFileSync(def, "{}");
      const second = resolveOutputPath(def, undefined, false);
      expect(second).toBe(join(dir, "abcdef123456-2.json"));

      writeFileSync(second, "{}");
      expect(resolveOutputPath(def, undefined, false)).toBe(join(dir, "abcdef123456-3.json"));
      expect(resolveOutputPath(def, undefined, true)).toBe(def);

      const custom = join(dir, "custom.json");
      expect(resolveOutputPath(def, custom, false)).toBe(custom);
      writeFileSync(custom, "{}");
      expect(() => resolveOutputPath(def, custom, false)).toThrow("Refusing to overwrite");
      expect(resolveOutputPath(def, custom, true)).toBe(custom);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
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
      expect(loaded.kind).toBe("pipeline-eval");
      if (loaded.kind === "pipeline-eval") {
        expect(loaded.questions[0]?.scores.answerCorrect).toBe(true);
      }
      expect(compareRuns(loaded, loaded).changes?.answerImproved).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20_000);

  it("resolves a commit or git ref to the newest rerun by createdAt while supporting explicit rerun refs", () => {
    const dir = mkdtempSync(join(tmpdir(), "eval-rerun-"));
    try {
      const commit = "7b6d5f59918c25df9bebc1f2860f618a85b4e7c1";
      const prefix = commit.slice(0, 12);
      const run1Path = join(dir, `${prefix}.json`);
      const run2Path = join(dir, `${prefix}-2.json`);
      const run3Path = join(dir, `${prefix}-3.json`);

      writeFileSync(
        run1Path,
        JSON.stringify(makeRun({ commit, createdAt: "2026-12-01T10:00:00.000Z" })),
      );
      writeFileSync(
        run2Path,
        JSON.stringify(makeRun({ commit, createdAt: "2026-12-01T10:05:00.000Z" })),
      );
      writeFileSync(
        run3Path,
        JSON.stringify(makeRun({ commit, createdAt: "2026-12-01T10:10:00.000Z" })),
      );

      // Commit prefix, full SHA, short unique prefix, and git ref all resolve to the newest rerun.
      expect(resolveResultPath(prefix, dir, () => null)).toBe(run3Path);
      expect(resolveResultPath(commit, dir, () => null)).toBe(run3Path);
      expect(resolveResultPath("7b6d5f", dir, () => null)).toBe(run3Path);
      expect(resolveResultPath("HEAD", dir, (ref) => (ref === "HEAD" ? commit : null))).toBe(
        run3Path,
      );

      // Explicit rerun suffix and direct file paths continue selecting the exact file requested.
      expect(resolveResultPath(`${prefix}-2`, dir, () => null)).toBe(run2Path);
      expect(resolveResultPath(`${commit}-2`, dir, () => null)).toBe(run2Path);
      expect(resolveResultPath("7b6d5f-2", dir, () => null)).toBe(run2Path);
      expect(resolveResultPath(run1Path, dir, () => null)).toBe(run1Path);

      // Missing explicit reruns must throw instead of silently falling back to the newest rerun.
      expect(() => resolveResultPath(`${prefix}-9`, dir, () => null)).toThrow(
        `No eval result file found for "${prefix}-9"`,
      );
      expect(() => resolveResultPath(`${commit}-9`, dir, () => null)).toThrow(
        `No eval result file found for "${commit}-9"`,
      );
      expect(() => resolveResultPath(`${prefix}-9.json`, dir, () => null)).toThrow(
        `No eval result file found for "${prefix}-9.json"`,
      );

      // If `--force` overwrote the base file more recently than `-3`, `createdAt` still wins.
      writeFileSync(
        run1Path,
        JSON.stringify(makeRun({ commit, createdAt: "2026-12-01T10:20:00.000Z" })),
      );
      expect(resolveResultPath("HEAD", dir, (ref) => (ref === "HEAD" ? commit : null))).toBe(
        run1Path,
      );

      // Tie-break equal `createdAt` timestamps in favor of the higher rerun suffix.
      writeFileSync(
        run1Path,
        JSON.stringify(makeRun({ commit, createdAt: "2026-12-01T10:30:00.000Z" })),
      );
      writeFileSync(
        run2Path,
        JSON.stringify(makeRun({ commit, createdAt: "2026-12-01T10:30:00.000Z" })),
      );
      expect(resolveResultPath(prefix, dir, () => null)).toBe(run2Path);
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
      expect(() => resolveResultPath("abcdef123456-9", dir, () => null)).toThrow(
        'No eval result file found for "abcdef123456-9"',
      );
      expect(() => resolveResultPath("abcdefabcdef-9", dir, () => null)).toThrow(
        'No eval result file found for "abcdefabcdef-9"',
      );
      expect(() => resolveResultPath("missing-ref", join(dir, "missing"), () => null)).toThrow(
        'No eval result file found for "missing-ref"',
      );
      expect(() => loadResultFile(badFile)).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("loads an aggregate baseline file, compares against pipeline-eval and baseline runs, and enforces mismatch guards", () => {
    const dir = mkdtempSync(join(tmpdir(), "eval-compare-baseline-"));
    try {
      const bucket = {
        count: 3,
        correctCitations: 1,
        citationRate: 1 / 3,
        recallAt: { "@1": 1 / 3, "@5": 2 / 3, "@6": 2 / 3 },
        mrr: 0.5,
        keywordZeroCount: 1,
      };
      const baseJson = {
        kind: "pipeline-eval-baseline" as const,
        commit: "aaaa111122223333444455556666777788889999",
        dirty: false,
        createdAt: "2026-12-03T08:17:35.530Z",
        mode: "gateway",
        promptVersion: "answer-v1",
        models: {
          embedding: "google:gemini-embedding-001@768",
          chat: "google:gemini-3.5-flash-lite",
        },
        embeddings: { fromCache: 100, embedded: 0 },
        chunkCount: 100,
        questionCount: 4,
        answerableCount: 3,
        noAnswerCount: 1,
        top1: {
          answerable: { count: 3, min: 0.7, median: 0.75, max: 0.8 },
          noAnswer: { count: 1, min: 0.6, median: 0.6, max: 0.6 },
          bestCutoff: { value: 0.65, misclassified: 0, answerableBelow: 0, noAnswerAtOrAbove: 0 },
        },
        metrics: makeRun().metrics,
        languageBreakdown: {
          en: bucket,
          viWithDiacritics: {
            count: 0,
            correctCitations: 0,
            citationRate: 0,
            recallAt: { "@1": 0, "@5": 0, "@6": 0 },
            mrr: 0,
            keywordZeroCount: 0,
          },
          viWithoutDiacritics: {
            count: 0,
            correctCitations: 0,
            citationRate: 0,
            recallAt: { "@1": 0, "@5": 0, "@6": 0 },
            mrr: 0,
            keywordZeroCount: 0,
          },
        },
        latencyMs: { min: 400, median: 700, p95: 900, max: 900 },
      };

      const baselineFile = join(dir, "baseline.json");
      writeFileSync(baselineFile, JSON.stringify(baseJson));

      const loadedBase = loadResultFile(baselineFile);
      expect(loadedBase.kind).toBe("pipeline-eval-baseline");

      const selfDiff = compareRuns(loadedBase, loadedBase);
      expect(selfDiff.changes).toBeNull();
      expect(formatComparison(selfDiff)).toContain("aggregate baseline");
      expect(formatComparison(selfDiff)).toContain(
        "Per-question deltas: unavailable (aggregate baseline has no per-question rows)",
      );

      const candidate = makeRun({
        commit: "bbbb111122223333444455556666777788889999",
        metrics: {
          ...makeRun().metrics,
          correctCitations: { correct: 2, answerable: 3, rate: 2 / 3 },
        },
      });
      const diff = compareRuns(loadedBase, candidate);
      expect(diff.changes).toBeNull();
      expect(diff.rows.find((r) => r.label === "Correct citations")?.delta).toBeCloseTo(1 / 3);
      expect(formatComparison(diff)).toContain("+33.3 pp  better");

      const wrongCountCand = makeRun({ questionCount: 3, answerableCount: 2, noAnswerCount: 1 });
      expect(() => compareRuns(loadedBase, wrongCountCand)).toThrow("different question counts");

      const mismatchedChunksCand = makeRun({ chunkCount: 250 });
      expect(() => compareRuns(loadedBase, mismatchedChunksCand)).toThrow(
        "not directly comparable",
      );
      const allowedMismatch = compareRuns(loadedBase, mismatchedChunksCand, {
        allowMismatch: true,
      });
      expect(allowedMismatch.differences.map((d) => d.field)).toEqual(["chunkCount"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
