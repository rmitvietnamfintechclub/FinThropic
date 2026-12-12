import { describe, expect, it } from "vitest";
import {
  computeJudgeAgreement,
  parseSupportLabels,
  summarizeSupportLabels,
  type SupportLabelRow,
} from "./supportLabels";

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
    expect(() => parseSupportLabels("{not json")).toThrow("Invalid JSON");
    expect(() => parseSupportLabels(JSON.stringify({ questionId: "q1" }))).toThrow(
      "Invalid support label row",
    );
  });

  it("computes empty summary and degenerate kappa / FN confusion branches", () => {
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
        [{ questionId: "q1", sentenceIndex: 0, verdict: "supported" }],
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
