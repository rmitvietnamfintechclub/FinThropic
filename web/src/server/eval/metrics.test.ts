import { describe, expect, it } from "vitest";
import { FALLBACK_REPLY } from "@/server/modules/chat";
import {
  computeEvalMetrics,
  countCitedSentences,
  scoreAnswerCorrectness,
  scoreCitations,
  scoreFallback,
  type MetricInputs,
} from "./metrics";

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

  it("guards numeric/code accuracy even when surrounding words match", () => {
    expect(
      scoreAnswerCorrectness({
        answerable: true,
        outcome: "answered",
        answer: "The membership fee is 60,000 VND per semester [1].",
        expectedAnswer: "The membership fee is 50,000 VND per semester.",
        expectedFacts: [],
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
      score: 0.8,
    });
  });
});
