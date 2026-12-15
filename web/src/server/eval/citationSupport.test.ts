import { describe, expect, it } from "vitest";
import type { LanguageModel } from "@/server/ai/ports";
import { evaluateCitationSupport, parseJudgeVerdict } from "./citationSupport";
import { computeJudgeAgreement, type SupportLabelRow } from "./supportLabels";

describe("automatic citation-support judge", () => {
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

  it("runs 1 call per cited sentence, aggregates Flash-Lite cost, and pairs with computeJudgeAgreement", async () => {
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
    expect(run.costAtFlashLitePricesUsd).toBeGreaterThan(0);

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

  it("estimates token counts and Flash-Lite cost when provider returns zero reported tokens", async () => {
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
    expect(zeroRun.costAtFlashLitePricesUsd).toBeGreaterThan(0);
  });
});
