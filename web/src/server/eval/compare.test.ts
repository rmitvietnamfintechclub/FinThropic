import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  compareRuns,
  formatComparison,
  loadResultFile,
  resolveResultPath,
  wilsonInterval95,
  type EvalResultFile,
} from "./compare";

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
  it("computes exact 95% Wilson intervals (16 of 20 is ~58% to 92%)", () => {
    const ci = wilsonInterval95(16, 20);
    expect(ci).not.toBeNull();
    expect(ci?.low).toBeCloseTo(0.584, 2);
    expect(ci?.high).toBeCloseTo(0.919, 2);
    expect(wilsonInterval95(0, 0)).toBeNull();
  });

  it("computes deltas and identifies improved and regressed question IDs", () => {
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
    expect(ansRow?.delta).toBeCloseTo(1 / 3);
    expect(diff.changes.retrievalImproved).toEqual(["q-2"]);
    expect(diff.changes.answerImproved).toEqual(["q-2"]);
    expect(diff.changes.citationImproved).toEqual(["q-2"]);
    expect(diff.changes.fallbackImproved).toEqual(["q-4"]);

    const formatted = formatComparison(diff);
    expect(formatted).toContain("aaaa11112222");
    expect(formatted).toContain("bbbb11112222");
    expect(formatted).toContain("+33.3 pp");
    expect(formatted).toContain("cand 95% Wilson CI");
  });

  it("resolves direct paths, commit prefixes, and git refs cleanly", () => {
    const dir = mkdtempSync(join(tmpdir(), "eval-compare-"));
    try {
      const run = makeRun({ commit: "abcdef1234567890abcdef1234567890abcdef12" });
      const file = join(dir, "abcdef123456.json");
      writeFileSync(file, JSON.stringify(run));

      expect(resolveResultPath(file, dir, () => null)).toBe(file);
      expect(resolveResultPath("abcdef", dir, () => null)).toBe(file);
      expect(
        resolveResultPath("HEAD~1", dir, (ref) =>
          ref === "HEAD~1" ? "abcdef1234567890abcdef1234567890abcdef12" : null,
        ),
      ).toBe(file);
      expect(loadResultFile(file).commit).toBe(run.commit);
      expect(() => resolveResultPath("missing-ref", dir, () => null)).toThrow(
        'No eval result file found for "missing-ref"',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
