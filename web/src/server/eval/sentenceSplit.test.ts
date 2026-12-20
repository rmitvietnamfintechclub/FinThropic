import { describe, expect, it } from "vitest";
import { extractCitedSentences, splitAnswerSentences } from "./sentenceSplit";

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

  it("skips fenced and indented code blocks while keeping inline code inside cited sentences", () => {
    const answer = [
      "First policy rule uses `arr[2]` here [1]. Second policy rule. [2] Third un-cited sentence.",
      "```python",
      "x = arr[1]",
      "```",
      "",
      "    y = cells[1]",
      "",
      "Fourth rule after code [9].",
    ].join("\n");

    const cited = extractCitedSentences(answer, [{ chunkId: "c1" }, { chunkId: "c2" }]);
    expect(cited).toEqual([
      {
        sentenceIndex: 0,
        sentence: "First policy rule uses `arr[2]` here [1].",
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

  it("resolves renumbered [n] markers through citations and falls back when citations are omitted", () => {
    const answer = "Budget rules apply [1]. Events need approval [2].";
    const retrievedChunks = [{ chunkId: "raw-first" }, { chunkId: "raw-second" }];
    const citations = [
      { number: 1, chunkId: "chunk-events" },
      { number: 2, chunkId: "chunk-budget" },
    ];

    expect(extractCitedSentences(answer, retrievedChunks, citations)).toEqual([
      {
        sentenceIndex: 0,
        sentence: "Budget rules apply [1].",
        citationNumbers: [1],
        chunkIds: ["chunk-events"],
      },
      {
        sentenceIndex: 1,
        sentence: "Events need approval [2].",
        citationNumbers: [2],
        chunkIds: ["chunk-budget"],
      },
    ]);

    expect(extractCitedSentences(answer, retrievedChunks)).toEqual([
      {
        sentenceIndex: 0,
        sentence: "Budget rules apply [1].",
        citationNumbers: [1],
        chunkIds: ["raw-first"],
      },
      {
        sentenceIndex: 1,
        sentence: "Events need approval [2].",
        citationNumbers: [2],
        chunkIds: ["raw-second"],
      },
    ]);
  });
});
