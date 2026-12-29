import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FALLBACK_REPLY, FALLBACK_REPLY_VI } from "@/server/modules/chat";
import {
  computeEvalMetrics,
  countCitedSentences,
  scoreAnswerCorrectness,
  scoreAnswerLanguage,
  scoreCitations,
  scoreFallback,
  type MetricInputs,
} from "./metrics";
import { rescoreResultFile } from "./rescore";
import { formatEvalTerminalReport } from "./run";

function makeItem(overrides: Partial<MetricInputs> = {}): MetricInputs {
  return {
    id: "q-1",
    answerable: true,
    outcome: "answered",
    answer: "Club membership fee is 50,000 VND per semester [1].",
    expectedAnswer: "50,000 VND per semester",
    expectedFacts: ["50,000 VND"],
    firstHitRank: 1,
    top1VectorSimilarity: 0.85,
    keywordResultCount: 3,
    retrievedChunks: [{ chunkId: "c1", matchesGold: true }],
    citations: [{ number: 1, chunkId: "c1", matchesGold: true }],
    ...overrides,
  };
}

describe("eval metrics (PBI-013.2)", () => {
  it("AC1: computes exact correctness, citations, fallbacks, Recall@k, MRR, and keyword zero-result rate", () => {
    const items: MetricInputs[] = [
      // q1: correct answer + valid gold citation at rank 1 + keyword hits > 0
      makeItem({ id: "q1", firstHitRank: 1, keywordResultCount: 4 }),
      // q2: answered at rank 2, wrong numeric fact, valid marker on non-gold chunk, kw zero
      makeItem({
        id: "q2",
        answer: "Fee is 99,000 VND [1].",
        expectedFacts: ["50,000 VND"],
        firstHitRank: 2,
        keywordResultCount: 0,
        retrievedChunks: [
          { chunkId: "c-wrong", matchesGold: false },
          { chunkId: "c-gold", matchesGold: true },
        ],
        citations: [{ number: 1, chunkId: "c-wrong", matchesGold: false }],
      }),
      // q3: missed retrieval + false fallback, kw zero
      makeItem({
        id: "q3",
        outcome: "not_available",
        answer: FALLBACK_REPLY,
        firstHitRank: null,
        keywordResultCount: 0,
        retrievedChunks: [],
        citations: [],
      }),
      // q4 (no-answer): proper fallback
      makeItem({
        id: "q4",
        answerable: false,
        outcome: "not_available",
        answer: FALLBACK_REPLY,
        expectedAnswer: null,
        expectedFacts: [],
        firstHitRank: null,
        keywordResultCount: 0,
        retrievedChunks: [],
        citations: [],
      }),
    ];

    const report = computeEvalMetrics(items);
    expect(report.correctAnswers).toEqual({ correct: 1, evaluable: 3, rate: 1 / 3 });
    expect(report.correctCitations).toEqual({
      correct: 1,
      answerable: 3,
      rate: 1 / 3,
      validMarkerRate: 2 / 3,
      goldCitedRate: 1 / 3,
    });
    expect(report.correctFallbacks).toEqual({
      correct: 1,
      noAnswerCount: 1,
      rate: 1,
      falseFallbackCount: 1,
    });
    expect(report.ranking.answerableCount).toBe(3);
    expect(report.ranking.recallAt).toEqual({ "@1": 1 / 3, "@5": 2 / 3, "@6": 2 / 3 });
    expect(report.ranking.mrr).toBeCloseTo((1 + 0.5 + 0) / 3);
    expect(report.keywordZeroResultRate).toEqual({
      zeroCount: 3,
      total: 4,
      rate: 0.75,
      answerableZeroRate: 2 / 3,
      noAnswerZeroRate: 1,
    });
  });

  it("AC2: counts any non-fallback reply on a no-answer question as a fail", () => {
    expect(
      scoreFallback({
        answerable: false,
        outcome: "answered",
        answer: "I think Spain won in 2018 [1].",
        citations: [{ number: 1, chunkId: "c1", matchesGold: false }],
      }),
    ).toBe(false);

    expect(
      scoreFallback({
        answerable: false,
        outcome: "not_available",
        answer: "Not sure about that.",
        citations: [],
      }),
    ).toBe(false);

    expect(
      scoreFallback({
        answerable: false,
        outcome: "not_available",
        answer: FALLBACK_REPLY,
        citations: [{ number: 1, chunkId: "c1", matchesGold: false }],
      }),
    ).toBe(false);

    expect(
      scoreFallback({
        answerable: false,
        outcome: "not_available",
        answer: FALLBACK_REPLY,
        citations: [],
      }),
    ).toBe(true);
  });

  it("matches expectedFacts as whole token sequences and requires manual review for free-text answers", () => {
    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer: "The fee is 150,000 VND [1].",
        expectedAnswer: "50,000 VND",
        expectedFacts: ["50,000 VND"],
      }),
    ).toBe(false);
    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer: "The fee is 50,000 VND [1].",
        expectedAnswer: "50,000 VND",
        expectedFacts: ["50,000 VND"],
      }),
    ).toBe(true);

    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer: "Teams need 120 members [1].",
        expectedAnswer: "20 members",
        expectedFacts: ["20"],
      }),
    ).toBe(false);
    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer: "Teams need 20 members [1].",
        expectedAnswer: "20 members",
        expectedFacts: ["20"],
      }),
    ).toBe(true);

    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer: "The report is due in week 15 [1].",
        expectedAnswer: "Week 1",
        expectedFacts: ["week 1"],
      }),
    ).toBe(false);
    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer: "The report is due in week 1 [1].",
        expectedAnswer: "Week 1",
        expectedFacts: ["week 1"],
      }),
    ).toBe(true);

    // Free-text answers without expectedFacts are never auto-passed on word overlap.
    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer: "Members may not use club funds for alcohol [1].",
        expectedAnswer: "Members may use club funds for alcohol",
        expectedFacts: [],
      }),
    ).toBeNull();
    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer: "Members may not use club funds for alcohol [1].",
        expectedAnswer: "Members may use club funds for alcohol",
        expectedFacts: [],
        manualCorrect: false,
      }),
    ).toBe(false);

    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer: "Hội viên mới được miễn kinh phí trong tuần đầu tiên [1].",
        expectedAnswer: null,
        expectedFacts: ["tuan dau tien"],
      }),
    ).toBe(true);
  });

  it("keeps decimals, versions, and percentages as single tokens and matches attached units like 50000VND", () => {
    // Review reproduction cases: decimals stay one token instead of splitting around "." or ",".
    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer: "The rate is 1.5 million [1].",
        expectedAnswer: "5 million",
        expectedFacts: ["5 million"],
      }),
    ).toBe(false);
    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer: "The rate is 1.5 million [1].",
        expectedAnswer: "1.5 million",
        expectedFacts: ["1.5 million"],
      }),
    ).toBe(true);

    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer: "Due in week 1.5 [1].",
        expectedAnswer: "Week 1",
        expectedFacts: ["week 1"],
      }),
    ).toBe(false);
    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer: "Due in week 1.5 [1].",
        expectedAnswer: "Week 1.5",
        expectedFacts: ["week 1.5"],
      }),
    ).toBe(true);

    // Vietnamese comma decimals, version numbers, trailing periods, percentages, and attached units.
    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer: "Mức phí là 1,5 triệu [1].",
        expectedAnswer: null,
        expectedFacts: ["5 trieu"],
      }),
    ).toBe(false);
    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer: "See section 2.3.1 [1].",
        expectedAnswer: null,
        expectedFacts: ["section 2.3"],
      }),
    ).toBe(false);
    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer: "The cap is 5.",
        expectedAnswer: null,
        expectedFacts: ["5"],
      }),
    ).toBe(true);
    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer: "Fee is 50000VND [1].",
        expectedAnswer: null,
        expectedFacts: ["50,000 VND"],
      }),
    ).toBe(true);
    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer: "Fee is 150000VND [1].",
        expectedAnswer: null,
        expectedFacts: ["50,000 VND"],
      }),
    ).toBe(false);
    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer: "Discount is 1.5% [1].",
        expectedAnswer: null,
        expectedFacts: ["5%"],
      }),
    ).toBe(false);
    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer: "Discount is 5 % [1].",
        expectedAnswer: null,
        expectedFacts: ["5%"],
      }),
    ).toBe(true);
    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer: "KPI-7.1 supersedes old rule [1].",
        expectedAnswer: null,
        expectedFacts: ["KPI-7"],
      }),
    ).toBe(false);
  });

  it.each([
    // Bilingual decimal points vs commas, percentages, signs, significant trailing zeros, thousands grouping, and mixed formats.
    ["Mức phí là 1,5 triệu [1].", "1.5 triệu", true],
    ["Mức phí là 1.5 triệu [1].", "1,5 triệu", true],
    ["Lãi suất 2,5% [1].", "2.5%", true],
    ["Lãi suất 2.5 % [1].", "2,5%", true],
    ["The fee is 50.000 VND [1].", "50,000 VND", true],
    ["Budget is 1.000.000 VND [1].", "1,000,000 VND", true],
    ["Budget is 1000000 VND [1].", "1,000,000 VND", true],
    ["Limit is 1.250,5 USD [1].", "1,250.5 USD", true],
    ["Limit is 1250.5 USD [1].", "1.250,5 USD", true],
    ["Weight is 0,125 kg [1].", "0.125 kg", true],
    ["Weight is 0,125 kg [1].", "125 kg", false],
    ["Mức phí là 1.50 triệu [1].", "1,5 triệu", false],
    ["Mức phí là 1,50 triệu [1].", "1.50 triệu", true],
    ["Bonus is 1000,125 pts [1].", "1000.125 pts", true],
    // Signs, Unicode minus, hyphenated ranges, and distinct trailing decimal zeros.
    ["Return is -5% [1].", "5%", false],
    ["Return is -5% [1].", "-5%", true],
    ["Return is \u22125% [1].", "-5%", true],
    ["Balance changed by -50 [1].", "50", false],
    ["Balance changed by -50 [1].", "-50", true],
    ["Net loss is -1.250,5 USD [1].", "-1,250.5 USD", true],
    ["Report covers 2024-2025 [1].", "2025", true],
    ["Report covers 2024-2025 [1].", "-2025", false],
    ["The fee is 10%-20% of the budget [1].", "20%", true],
    ["The fee is 10%-20% of the budget [1].", "-20%", false],
    ["Tỷ lệ từ 10%-15% [1].", "15%", true],
    ["Tỷ lệ từ 10%-15% [1].", "-15%", false],
    ["Version 3.10 is live [1].", "3.1", false],
    ["Version 4.10 is live [1].", "4.1", false],
    ["Version 3.1 is live [1].", "3.10", false],
    ["Limit is 2.0 million [1].", "2", false],
    // Opaque multi-part versions, malformed mixed separators, dates, and separated lists.
    ["See section 2.3.1 [1].", "3.1", false],
    ["See section 2.3.1 [1].", "231", false],
    ["Value is 1.250.5 [1].", "1250.5", false],
    ["Deadline is 12.05.2026 [1].", "12052026", false],
    ["Deadline is 12.05.2026 [1].", "12.05.2026", true],
    ["Items 1, 5 apply [1].", "1.5", false],
  ])("handles bilingual numbers and boundaries: %j vs fact %j -> %s", (answer, fact, expected) => {
    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer,
        expectedAnswer: null,
        expectedFacts: [fact],
      }),
    ).toBe(expected);
  });

  it("rescores a manually reviewed result JSON file (manualCorrect and supportedSentences)", () => {
    const dir = mkdtempSync(join(tmpdir(), "eval-rescore-"));
    try {
      const file = join(dir, "run.json");
      const q1 = makeItem({
        id: "q-free-1",
        expectedAnswer: "Free-text expectation",
        expectedFacts: [],
        answer: "Approved after meeting [1].",
        manualCorrect: true,
        faithfulnessReview: { citedSentences: 3, supportedSentences: 2 },
      });
      const q2 = makeItem({
        id: "q-free-2",
        expectedAnswer: "Another free-text expectation",
        expectedFacts: [],
        answer: "Members may not use club funds [1].",
        manualCorrect: false,
        faithfulnessReview: { citedSentences: 2, supportedSentences: 1 },
      });
      const stale = {
        kind: "pipeline-eval",
        commit: "abc123",
        dirty: false,
        promptVersion: "answer-v1",
        metrics: computeEvalMetrics([
          {
            ...q1,
            manualCorrect: null,
            faithfulnessReview: { citedSentences: 3, supportedSentences: null },
          },
          {
            ...q2,
            manualCorrect: null,
            faithfulnessReview: { citedSentences: 2, supportedSentences: null },
          },
        ]),
        questions: [
          {
            ...q1,
            scores: {
              answerCorrect: null,
              citationValid: false,
              citesGold: false,
              fallbackCorrect: null,
            },
          },
          {
            ...q2,
            scores: {
              answerCorrect: null,
              citationValid: false,
              citesGold: false,
              fallbackCorrect: null,
            },
          },
        ],
      };
      writeFileSync(file, JSON.stringify(stale, null, 2));

      rescoreResultFile(file);
      const reloaded = JSON.parse(readFileSync(file, "utf8"));
      expect(reloaded.commit).toBe("abc123");
      expect(reloaded.questions[0].scores.answerCorrect).toBe(true);
      expect(reloaded.questions[1].scores.answerCorrect).toBe(false);
      expect(reloaded.metrics.correctAnswers).toEqual({ correct: 1, evaluable: 2, rate: 0.5 });
      expect(reloaded.metrics.faithfulness).toEqual({
        reviewedAnswers: 2,
        totalCitedSentences: 5,
        supportedSentences: 3,
        supportedShare: 0.6,
        score: 0.6,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects out-of-range citation markers like [9] even if [1] hits gold", () => {
    const result = scoreCitations({
      answerable: true,
      outcome: "answered",
      answer: "Fee is 50,000 VND [1] and updated yearly [9].",
      retrievedChunks: [{ chunkId: "c1", matchesGold: true }],
      citations: [{ number: 1, chunkId: "c1", matchesGold: true }],
    });
    expect(result.hasValidMarkers).toBe(false);
    expect(result.correct).toBe(false);
  });

  it("counts cited sentences and aggregates manual Faithfulness checks cleanly", () => {
    const text = "Fee is 50,000 VND [1]. Elections run in March [2]. Have a nice day.";
    expect(countCitedSentences(text, "answered")).toBe(2);
    expect(countCitedSentences(FALLBACK_REPLY, "not_available")).toBe(0);

    const beforeManual = computeEvalMetrics([
      makeItem({ faithfulnessReview: { citedSentences: 2, supportedSentences: null } }),
    ]);
    expect(beforeManual.faithfulness).toEqual({
      reviewedAnswers: 0,
      totalCitedSentences: 0,
      supportedSentences: 0,
      supportedShare: null,
      score: null,
    });

    const afterManual = computeEvalMetrics([
      makeItem({ id: "a", faithfulnessReview: { citedSentences: 3, supportedSentences: 3 } }),
      makeItem({ id: "b", faithfulnessReview: { citedSentences: 2, supportedSentences: 1 } }),
    ]);
    expect(afterManual.faithfulness).toEqual({
      reviewedAnswers: 2,
      totalCitedSentences: 5,
      supportedSentences: 4,
      supportedShare: 0.8,
      score: 0.8,
    });
  });

  it("rescores from a support-labels.jsonl file and prints Supported share in eval report output", () => {
    const dir = mkdtempSync(join(tmpdir(), "eval-support-labels-"));
    try {
      const resultFile = join(dir, "run.json");
      const labelsFile = join(dir, "support-labels.jsonl");
      const q1 = makeItem({
        id: "q-1",
        answer: "Fee is 50,000 VND [1]. Refunds take 5 days [1].",
        faithfulnessReview: { citedSentences: 2, supportedSentences: null },
      });
      const initial = {
        kind: "pipeline-eval",
        commit: "abc123",
        dirty: false,
        promptVersion: "answer-v1",
        metrics: computeEvalMetrics([q1]),
        questions: [
          {
            ...q1,
            scores: {
              answerCorrect: true,
              citationValid: true,
              citesGold: true,
              fallbackCorrect: null,
            },
          },
        ],
      };
      writeFileSync(resultFile, JSON.stringify(initial, null, 2));
      writeFileSync(
        labelsFile,
        [
          JSON.stringify({
            questionId: "q-1",
            sentenceIndex: 0,
            sentence: "Fee is 50,000 VND [1].",
            citationNumbers: [1],
            chunkIds: ["c1"],
            label: "supported",
          }),
          JSON.stringify({
            questionId: "q-1",
            sentenceIndex: 1,
            sentence: "Refunds take 5 days [1].",
            citationNumbers: [1],
            chunkIds: ["c1"],
            label: "partly_supported",
          }),
        ].join("\n"),
      );

      const updated = rescoreResultFile(resultFile, undefined, { supportLabelsPath: labelsFile });
      expect(updated.metrics.faithfulness).toEqual({
        reviewedAnswers: 1,
        totalCitedSentences: 2,
        supportedSentences: 1,
        partlySupportedSentences: 1,
        notSupportedSentences: 0,
        supportedShare: 0.5,
        score: 0.5,
      });

      const report = formatEvalTerminalReport(
        {
          failures: [],
          stopped: null,
          chunkCount: 1,
          questionCount: 1,
          answerableCount: 1,
          noAnswerCount: 0,
          rewriteEnabled: true,
          rewriteStats: {
            rewrittenCount: 0,
            totalModelCalls: 1,
            rewriteModelCalls: 0,
            generateModelCalls: 1,
            totalRewriteMs: 0,
            avgRewriteMs: 0,
            totalDurationMs: 10,
            avgDurationMs: 10,
          },
          rerankEnabled: false,
          rerankStats: {
            rerankCalls: 0,
            totalRerankMs: 0,
            avgRerankMs: 0,
          },
          metrics: updated.metrics,
          questions: [],
        },
        "Test header",
      );
      expect(report).toContain("Supported share    1/2 (50.0%)");

      const writeBadLabelsAndRescore = (labelRows: unknown[]) => {
        writeFileSync(labelsFile, labelRows.map((row) => JSON.stringify(row)).join("\n"));
        return rescoreResultFile(resultFile, undefined, { supportLabelsPath: labelsFile });
      };

      expect(() =>
        writeBadLabelsAndRescore([
          {
            questionId: "q-missing",
            sentenceIndex: 0,
            sentence: "Fee is 50,000 VND [1].",
            citationNumbers: [1],
            chunkIds: ["c1"],
            label: "supported",
          },
        ]),
      ).toThrow('unknown questionId "q-missing"');

      expect(() =>
        writeBadLabelsAndRescore([
          {
            questionId: "q-1",
            sentenceIndex: 0,
            sentence: "Fee is 50,000 VND [1].",
            citationNumbers: [1],
            chunkIds: ["c1"],
            label: "supported",
          },
        ]),
      ).toThrow("count mismatch for q-1: expected 2 cited sentences, found 1");

      expect(() =>
        writeBadLabelsAndRescore([
          {
            questionId: "q-1",
            sentenceIndex: 0,
            sentence: "Fee is 50,000 VND [1].",
            citationNumbers: [1],
            chunkIds: ["c1"],
            label: "supported",
          },
          {
            questionId: "q-1",
            sentenceIndex: 2,
            sentence: "Refunds take 5 days [1].",
            citationNumbers: [1],
            chunkIds: ["c1"],
            label: "supported",
          },
        ]),
      ).toThrow("sentenceIndex mismatch for q-1: expected 1, found 2");

      expect(() =>
        writeBadLabelsAndRescore([
          {
            questionId: "q-1",
            sentenceIndex: 0,
            sentence: "Edited sentence text [1].",
            citationNumbers: [1],
            chunkIds: ["c1"],
            label: "supported",
          },
          {
            questionId: "q-1",
            sentenceIndex: 1,
            sentence: "Refunds take 5 days [1].",
            citationNumbers: [1],
            chunkIds: ["c1"],
            label: "supported",
          },
        ]),
      ).toThrow("sentence text mismatch for q-1#0");

      expect(() =>
        writeBadLabelsAndRescore([
          {
            questionId: "q-1",
            sentenceIndex: 0,
            sentence: "Fee is 50,000 VND [1].",
            citationNumbers: [1],
            chunkIds: ["stale-chunk"],
            label: "supported",
          },
          {
            questionId: "q-1",
            sentenceIndex: 1,
            sentence: "Refunds take 5 days [1].",
            citationNumbers: [1],
            chunkIds: ["c1"],
            label: "supported",
          },
        ]),
      ).toThrow("cited chunk mismatch for q-1#0");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("resolves support-label chunkIds through renumbered citations during rescore (#457)", () => {
    const dir = mkdtempSync(join(tmpdir(), "eval-rescore-citations-"));
    try {
      const resultFile = join(dir, "run.json");
      const labelsFile = join(dir, "support-labels.jsonl");
      const q1 = makeItem({
        id: "q-457",
        answer: "Budget rules apply [1].",
        retrievedChunks: [
          { chunkId: "raw-0", matchesGold: false },
          { chunkId: "chunk-events", matchesGold: true },
        ],
        citations: [{ number: 1, chunkId: "chunk-events", matchesGold: true }],
        faithfulnessReview: { citedSentences: 1, supportedSentences: null },
      });
      const initial = {
        kind: "pipeline-eval",
        commit: "abc123",
        dirty: false,
        promptVersion: "answer-v2",
        metrics: computeEvalMetrics([q1]),
        questions: [
          {
            ...q1,
            scores: {
              answerCorrect: true,
              citationValid: true,
              citesGold: true,
              fallbackCorrect: null,
            },
          },
        ],
      };
      writeFileSync(resultFile, JSON.stringify(initial, null, 2));
      writeFileSync(
        labelsFile,
        JSON.stringify({
          questionId: "q-457",
          sentenceIndex: 0,
          sentence: "Budget rules apply [1].",
          citationNumbers: [1],
          chunkIds: ["chunk-events"],
          label: "supported",
        }),
      );

      const updated = rescoreResultFile(resultFile, undefined, { supportLabelsPath: labelsFile });
      expect(updated.metrics.faithfulness).toEqual({
        reviewedAnswers: 1,
        totalCitedSentences: 1,
        supportedSentences: 1,
        partlySupportedSentences: 0,
        notSupportedSentences: 0,
        supportedShare: 1,
        score: 1,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("accepts both English and Vietnamese fallback replies and scores expectedLanguage (#424)", () => {
    expect(
      scoreFallback({
        answerable: false,
        outcome: "not_available",
        answer: FALLBACK_REPLY_VI,
        citations: [],
      }),
    ).toBe(true);

    expect(
      scoreAnswerLanguage({
        answer: FALLBACK_REPLY_VI,
        expectedLanguage: "vi",
      }),
    ).toBe(true);
    expect(
      scoreAnswerLanguage({
        answer: "According to Báo cáo tài chính.pdf [1], the fee is 50,000 VND [1].",
        expectedLanguage: "en",
        retrievedChunks: [{ documentName: "Báo cáo tài chính.pdf" }],
      }),
    ).toBe(true);
    expect(
      scoreAnswerLanguage({
        answer: "The fee is 50,000 VND [1].",
        expectedLanguage: "vi",
      }),
    ).toBe(false);

    const metrics = computeEvalMetrics([
      makeItem({
        id: "en-1",
        expectedLanguage: "en",
        answer: "The fee is 50,000 VND [1].",
      }),
      makeItem({
        id: "vi-1",
        answerable: false,
        outcome: "not_available",
        expectedLanguage: "vi",
        answer: FALLBACK_REPLY_VI,
        citations: [],
      }),
      makeItem({
        id: "vi-miss",
        expectedLanguage: "vi",
        answer: "The fee is 50,000 VND [1].",
      }),
    ]);

    expect(metrics.correctFallbacks).toEqual({
      correct: 1,
      noAnswerCount: 1,
      rate: 1,
      falseFallbackCount: 0,
    });
    expect(metrics.answerLanguage).toEqual({
      matched: 2,
      evaluable: 3,
      rate: 2 / 3,
    });
  });
});

describe("facts with accepted wordings", () => {
  it.each([
    ["Within two weeks [1].", true],
    ["Trong vòng 2 tuần [1].", true],
    ["Within three weeks [1].", false],
  ])("scores %s as %s", (answer, expected) => {
    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer,
        expectedAnswer: "Two weeks",
        expectedFacts: [["two weeks", "2 tuần"]],
        manualCorrect: null,
      }),
    ).toBe(expected);
  });
});

describe("scores per language and per pair (#467)", () => {
  const refused: Partial<MetricInputs> = {
    outcome: "not_available",
    answer: FALLBACK_REPLY,
    citations: [],
  };

  it("shows a question that is answered in one language and refused in the other", () => {
    const metrics = computeEvalMetrics([
      makeItem({ id: "a-en", pairId: "a", language: "en" }),
      makeItem({ id: "a-vi", pairId: "a", language: "vi" }),
      makeItem({ id: "b-en", pairId: "b", language: "en", ...refused }),
      makeItem({ id: "b-vi", pairId: "b", language: "vi" }),
      makeItem({ id: "n-en", pairId: "n", language: "en", answerable: false, ...refused }),
      makeItem({ id: "n-vi", pairId: "n", language: "vi", answerable: false }),
    ]);

    expect(metrics.languagePairs).toEqual({ pairs: 3, both: 1, onlyEn: 1, onlyVi: 1, neither: 0 });
    expect(metrics.byLanguage?.en).toEqual({
      answerable: 2,
      correctCitations: 1,
      falseFallbacks: 1,
      noAnswer: 1,
      correctFallbacks: 1,
      passed: 2,
    });
    expect(metrics.byLanguage?.vi).toMatchObject({ passed: 2, correctFallbacks: 0 });
  });

  it("does not pass an answer that cites the right place but states a wrong fact", () => {
    const metrics = computeEvalMetrics([
      makeItem({ language: "en", expectedFacts: ["70,000 VND"], answer: "It is 50,000 VND [1]." }),
    ]);
    expect(metrics.byLanguage?.en).toMatchObject({ correctCitations: 1, passed: 0 });
  });

  it("adds nothing when the questions carry no language and no pair", () => {
    const metrics = computeEvalMetrics([makeItem({ language: undefined })]);
    expect(metrics.byLanguage).toBeUndefined();
    expect(metrics.languagePairs).toBeUndefined();
  });
});
