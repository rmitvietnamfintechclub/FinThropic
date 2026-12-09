import { describe, expect, it } from "vitest";
import type { LanguageModel } from "@/server/ai/ports";
import {
  computeJudgeAgreement,
  evaluateCitationSupport,
  extractCitedSentences,
  parseJudgeVerdict,
  parseSupportLabels,
  splitAnswerSentences,
  summarizeSupportLabels,
  type SupportLabelRow,
} from "./citationSupport";

describe("splitAnswerSentences & extractCitedSentences", () => {
  it("keeps trailing citation groups attached and avoids splitting abbreviations or numbered list items", () => {
    const answer = [
      "1. Overview of office details:",
      "The office sits at P. Tan Phong, Q. 7, Tp. HCM [1][2].",
      "Requests require signatures, forms, v.v. before submission [2].",
      "The fee is 200,000 VND. [1]",
      "",
      "[1][2]",
    ].join("\n");

    const sentences = splitAnswerSentences(answer);
    expect(sentences).toEqual([
      "1. Overview of office details:",
      "The office sits at P. Tan Phong, Q. 7, Tp. HCM [1][2].",
      "Requests require signatures, forms, v.v. before submission [2].",
      "The fee is 200,000 VND. [1] [1][2]",
    ]);

    const cited = extractCitedSentences(answer, [{ chunkId: "c1" }, { chunkId: "c2" }]);
    expect(cited).toEqual([
      {
        sentenceIndex: 0,
        sentence: "The office sits at P. Tan Phong, Q. 7, Tp. HCM [1][2].",
        citationNumbers: [1, 2],
        chunkIds: ["c1", "c2"],
      },
      {
        sentenceIndex: 1,
        sentence: "Requests require signatures, forms, v.v. before submission [2].",
        citationNumbers: [2],
        chunkIds: ["c2"],
      },
      {
        sentenceIndex: 2,
        sentence: "The fee is 200,000 VND. [1] [1][2]",
        citationNumbers: [1, 2],
        chunkIds: ["c1", "c2"],
      },
    ]);
  });

  it("splits consecutive sentences ending with citations cleanly and skips fenced code blocks", () => {
    const answer = [
      "First policy rule [1]. Second policy rule. [2] Third un-cited sentence.",
      "```python",
      "x = arr[1]",
      "```",
      "Fourth rule after code [9].",
    ].join("\n");

    const cited = extractCitedSentences(answer, [{ chunkId: "c1" }, { chunkId: "c2" }]);
    expect(cited).toEqual([
      {
        sentenceIndex: 0,
        sentence: "First policy rule [1].",
        citationNumbers: [1],
        chunkIds: ["c1"],
      },
      {
        sentenceIndex: 1,
        sentence: "Second policy rule. [2]",
        citationNumbers: [2],
        chunkIds: ["c2"],
      },
    ]);
  });
});

describe("parseSupportLabels & summarizeSupportLabels", () => {
  it("parses valid JSONL rows, summarizes strict and lenient support shares, and rejects duplicates", () => {
    const rows: SupportLabelRow[] = [
      {
        questionId: "q1",
        sentenceIndex: 0,
        language: "en",
        sentence: "The fee is 100k [1].",
        citationNumbers: [1],
        chunkIds: ["c1"],
        label: "supported",
      },
      {
        questionId: "q1",
        sentenceIndex: 1,
        language: "en",
        sentence: "Refunds arrive within 3 days [2].",
        citationNumbers: [2],
        chunkIds: ["c2"],
        label: "partly_supported",
        notes: "Minor scope exaggeration",
      },
      {
        questionId: "q2",
        sentenceIndex: 0,
        language: "vi",
        sentence: "Meetings run on Sunday [1].",
        citationNumbers: [1],
        chunkIds: ["c1"],
        label: "not_supported",
      },
    ];
    const jsonl = rows.map((r) => JSON.stringify(r)).join("\n");
    const parsed = parseSupportLabels(jsonl);
    expect(parsed).toEqual(rows);

    const summary = summarizeSupportLabels(parsed);
    expect(summary.reviewedAnswers).toBe(2);
    expect(summary.totalCitedSentences).toBe(3);
    expect(summary.supportedSentences).toBe(1);
    expect(summary.partlySupportedSentences).toBe(1);
    expect(summary.notSupportedSentences).toBe(1);
    expect(summary.supportedShare).toBeCloseTo(1 / 3);
    expect(summary.lenientSupportedShare).toBeCloseTo(2 / 3);
    expect(summary.unsupportedRate).toBeCloseTo(2 / 3);

    expect(() => parseSupportLabels(`${jsonl}\n${JSON.stringify(rows[0])}`)).toThrow("Duplicate");
  });
});

describe("automatic judge & agreement", () => {
  it("parses fenced JSON, plain verdicts, and fails closed on invalid output", () => {
    expect(parseJudgeVerdict('```json\n{"verdict":"supported"}\n```')).toEqual({
      verdict: "supported",
      parseFailed: false,
    });
    expect(parseJudgeVerdict("not_supported")).toEqual({
      verdict: "not_supported",
      parseFailed: false,
    });
    expect(parseJudgeVerdict("cannot decide maybe")).toEqual({
      verdict: "not_supported",
      parseFailed: true,
    });
  });

  it("runs 1 call per cited sentence, aggregates token cost, and computes kappa & confusion matrix", async () => {
    const model: LanguageModel = {
      async generate({ prompt }) {
        if (prompt.includes("contradicted claim")) {
          return { text: '{"verdict":"not_supported"}', tokens: 220 };
        }
        if (prompt.includes("bad output")) {
          return { text: "garbage response", tokens: 200 };
        }
        return { text: '{"verdict":"supported"}', tokens: 210 };
      },
    };

    const run = await evaluateCitationSupport(model, [
      {
        questionId: "q1",
        sentenceIndex: 0,
        sentence: "The membership fee is 50k [1].",
        passages: ["Membership fee is 50k per semester."],
      },
      {
        questionId: "q1",
        sentenceIndex: 1,
        sentence: "Meetings require bad output [1].",
        passages: ["Meetings require 5 days notice."],
      },
      {
        questionId: "q2",
        sentenceIndex: 0,
        sentence: "This sentence states a contradicted claim [2].",
        passages: ["Different rule entirely."],
      },
    ]);

    expect(run.answeredCount).toBe(2);
    expect(run.totalSentences).toBe(3);
    expect(run.supportedCount).toBe(1);
    expect(run.notSupportedCount).toBe(2);
    expect(run.parseFailureCount).toBe(1);
    expect(run.supportedShare).toBeCloseTo(1 / 3);
    expect(run.totalTokens).toBe(630);
    expect(run.estimatedCostUsd).toBeGreaterThan(0);

    const human: SupportLabelRow[] = [
      {
        questionId: "q1",
        sentenceIndex: 0,
        sentence: "s1",
        citationNumbers: [1],
        chunkIds: ["c1"],
        label: "supported",
      },
      {
        questionId: "q1",
        sentenceIndex: 1,
        sentence: "s2",
        citationNumbers: [1],
        chunkIds: ["c1"],
        label: "supported",
      },
      {
        questionId: "q2",
        sentenceIndex: 0,
        sentence: "s3",
        citationNumbers: [2],
        chunkIds: ["c2"],
        label: "partly_supported",
      },
    ];

    const agreement = computeJudgeAgreement(human, run.results);
    expect(agreement.pairedCount).toBe(3);
    expect(agreement.confusionMatrix).toEqual({ tp: 1, fp: 1, tn: 1, fn: 0 });
    expect(agreement.strictAgreementCount).toBe(2);
    expect(agreement.strictAgreementRate).toBeCloseTo(2 / 3);
    expect(agreement.lenientAgreementRate).toBeCloseTo(1 / 3);
    expect(agreement.errorCatchRecall).toBe(1);
    expect(agreement.errorFlagPrecision).toBe(0.5);
    expect(agreement.cohensKappa).toBeCloseTo(0.4);
  });

  it("handles zero-token model usage fallback and degenerate kappa / empty summary branches", async () => {
    expect(summarizeSupportLabels([])).toEqual({
      reviewedAnswers: 0,
      totalCitedSentences: 0,
      supportedSentences: 0,
      partlySupportedSentences: 0,
      notSupportedSentences: 0,
      supportedShare: null,
      lenientSupportedShare: null,
      unsupportedRate: null,
    });

    const zeroTokenModel: LanguageModel = {
      async generate() {
        return { text: '{"verdict":"supported"}', tokens: 0 };
      },
    };
    const zeroRun = await evaluateCitationSupport(zeroTokenModel, [
      {
        questionId: "q1",
        sentenceIndex: 0,
        sentence: "The fee is 50k [1].",
        passages: ["Fee is 50k."],
      },
    ]);
    expect(zeroRun.totalTokens).toBeGreaterThan(0);
    expect(zeroRun.estimatedInputTokens).toBeGreaterThan(0);
    expect(zeroRun.estimatedOutputTokens).toBeGreaterThan(0);
    expect(zeroRun.estimatedCostUsd).toBeGreaterThan(0);

    expect(computeJudgeAgreement([], []).cohensKappa).toBeNull();
    expect(
      computeJudgeAgreement(
        [
          {
            questionId: "q1",
            sentenceIndex: 0,
            sentence: "s1",
            citationNumbers: [1],
            chunkIds: ["c1"],
            label: "supported",
          },
        ],
        zeroRun.results,
      ).cohensKappa,
    ).toBe(1);

    const fnAgreement = computeJudgeAgreement(
      [
        {
          questionId: "q1",
          sentenceIndex: 0,
          sentence: "s1",
          citationNumbers: [1],
          chunkIds: ["c1"],
          label: "supported",
        },
        {
          questionId: "q1",
          sentenceIndex: 1,
          sentence: "s2",
          citationNumbers: [1],
          chunkIds: ["c1"],
          label: "partly_supported",
        },
      ],
      [
        { questionId: "q1", sentenceIndex: 0, verdict: "supported" },
        { questionId: "q1", sentenceIndex: 1, verdict: "supported" },
      ],
    );
    expect(fnAgreement.confusionMatrix).toEqual({ tp: 0, fp: 0, tn: 1, fn: 1 });
    expect(fnAgreement.errorCatchRecall).toBe(0);
    expect(fnAgreement.errorFlagPrecision).toBeNull();
    expect(fnAgreement.cohensKappa).toBe(0);
  });
});
