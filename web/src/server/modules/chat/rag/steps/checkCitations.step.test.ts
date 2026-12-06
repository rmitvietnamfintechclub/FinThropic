import { afterEach, describe, expect, it, vi } from "vitest";
import { logger } from "@/server/utils/logger";
import type { RagChunk, RagContext } from "../types";
import { checkCitationsStep } from "./checkCitations.step";

function makeChunks(count: number): RagChunk[] {
  return Array.from({ length: count }, (_, idx) => ({
    chunkId: `chunk-${idx + 1}`,
    documentName: `Handbook-${idx + 1}.pdf`,
    text: `Secret body text ${idx + 1}`,
    page: idx + 1,
    score: 0.85 - idx * 0.05,
  }));
}

function makeCtx(overrides: Partial<RagContext>): RagContext {
  return {
    question: "Confidential member question about fees?",
    history: [],
    chunks: makeChunks(4),
    answer: "The fee is 200k [1].",
    citations: [],
    outcome: "answered",
    timings: {},
    ...overrides,
  };
}

describe("checkCitationsStep (PBI-010.2 #88)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("AC2 Do #2: removes [5] when only 4 chunks were retrieved and logs without question or answer text", async () => {
    const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const ctx = makeCtx({
      chunks: makeChunks(4),
      answer: "The membership fee is 200k [1]. Events cost 50k [5].",
      citations: [
        { number: 1, chunkId: "chunk-1", documentName: "Handbook-1.pdf", page: 1, label: "page 1" },
        { number: 5, chunkId: "fake", documentName: "Invented.pdf", page: 9, label: "page 9" },
      ],
    });

    const out = await checkCitationsStep.run(ctx);

    expect(out.outcome).toBe("answered");
    expect(out.answer).toBe("The membership fee is 200k [1]. Events cost 50k.");
    expect(out.citations).toEqual([
      { number: 1, chunkId: "chunk-1", documentName: "Handbook-1.pdf", page: 1, label: "page 1" },
    ]);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith("chat.invalid_citations_dropped", {
      droppedNumbers: [5],
      droppedCount: 1,
      retrievedCount: 4,
    });
    const serializedLog = JSON.stringify(warnSpy.mock.calls);
    expect(serializedLog).not.toContain("Confidential member question");
    expect(serializedLog).not.toContain("Events cost 50k");
    expect(serializedLog).not.toContain("Secret body text");
  });

  it("TC2: drops [7] when only 5 chunks were retrieved and keeps outcome answered even with 0 valid citations", async () => {
    const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const ctx = makeCtx({
      chunks: makeChunks(5),
      answer: "The board meets monthly [7].",
    });

    const out = await checkCitationsStep.run(ctx);

    expect(out.outcome).toBe("answered");
    expect(out.answer).toBe("The board meets monthly.");
    expect(out.citations).toEqual([]);
    expect(warnSpy).toHaveBeenCalledWith("chat.invalid_citations_dropped", {
      droppedNumbers: [7],
      droppedCount: 1,
      retrievedCount: 5,
    });
  });

  it("prunes invalid numbers inside comma lists and adjacent brackets while preserving valid ones", async () => {
    const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const ctx = makeCtx({
      chunks: makeChunks(4),
      answer:
        "See [1, 5, 2] and [0, 9]. Also [1][6] and [8][2]. Mid-sentence [5] keeps single spacing.\nNext line [7]\nLast [3].",
    });

    const out = await checkCitationsStep.run(ctx);

    expect(out.answer).toBe(
      "See [1, 2] and. Also [1] and [2]. Mid-sentence keeps single spacing.\nNext line\nLast [3].",
    );
    expect(out.citations.map((c) => c.number)).toEqual([1, 2, 3]);
    expect(warnSpy).toHaveBeenCalledWith("chat.invalid_citations_dropped", {
      droppedNumbers: [5, 0, 9, 6, 8, 7],
      droppedCount: 6,
      retrievedCount: 4,
    });
  });

  it("preserves non-numeric brackets and Markdown links untouched and does not log when all citations are valid", async () => {
    const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const ctx = makeCtx({
      chunks: makeChunks(2),
      answer: "See [Note], [Budget, rows 2-5], [1](https://example.com), and [1][2].",
    });

    const out = await checkCitationsStep.run(ctx);

    expect(out.answer).toBe(
      "See [Note], [Budget, rows 2-5], [1](https://example.com), and [1][2].",
    );
    expect(out.citations.map((c) => c.number)).toEqual([1, 2]);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("leaves inline code spans and fenced code blocks untouched while still checking prose citations", async () => {
    const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const inlineCtx = makeCtx({
      chunks: makeChunks(2),
      answer: "Use `values[5]` in the sheet [1].",
    });

    const inlineOut = await checkCitationsStep.run(inlineCtx);

    expect(inlineOut.answer).toBe("Use `values[5]` in the sheet [1].");
    expect(inlineOut.citations.map((c) => c.number)).toEqual([1]);
    expect(warnSpy).not.toHaveBeenCalled();

    const fencedAnswer = [
      "Copy this snippet [1]:",
      "```python",
      "x = arr[7]",
      "y = arr[2]",
      "```",
      "Invalid prose marker [9] still drops.",
    ].join("\n");
    const fencedCtx = makeCtx({
      chunks: makeChunks(2),
      answer: fencedAnswer,
    });

    const fencedOut = await checkCitationsStep.run(fencedCtx);

    expect(fencedOut.answer).toBe(
      [
        "Copy this snippet [1]:",
        "```python",
        "x = arr[7]",
        "y = arr[2]",
        "```",
        "Invalid prose marker still drops.",
      ].join("\n"),
    );
    // [2] inside the fenced block must not be extracted as a citation either.
    expect(fencedOut.citations.map((c) => c.number)).toEqual([1]);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith("chat.invalid_citations_dropped", {
      droppedNumbers: [9],
      droppedCount: 1,
      retrievedCount: 2,
    });
  });

  it("handles multi-backtick code spans, tilde fences, and unmatched backticks safely", async () => {
    const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const answer = [
      "Double ticks ``use `arr[8]` here`` and prose [5].",
      "~~~ts",
      "const cell = grid[6];",
      "~~~",
      "A stray ` backtick still drops [7] and keeps [1].",
    ].join("\n");
    const out = await checkCitationsStep.run(makeCtx({ chunks: makeChunks(2), answer }));

    expect(out.answer).toBe(
      [
        "Double ticks ``use `arr[8]` here`` and prose.",
        "~~~ts",
        "const cell = grid[6];",
        "~~~",
        "A stray ` backtick still drops and keeps [1].",
      ].join("\n"),
    );
    expect(out.citations.map((c) => c.number)).toEqual([1]);
    expect(warnSpy).toHaveBeenCalledWith("chat.invalid_citations_dropped", {
      droppedNumbers: [5, 7],
      droppedCount: 2,
      retrievedCount: 2,
    });
  });

  it("keeps cells[9] inside an indented code block", async () => {
    const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const answer = "Use this formula [1]:\n\n    total = cells[9]\n\nThen check it [2].";
    const out = await checkCitationsStep.run(makeCtx({ chunks: makeChunks(2), answer }));

    expect(out.answer).toBe(answer);
    expect(out.citations.map((c) => c.number)).toEqual([1, 2]);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it.each([
    ["after a heading", "## Formula\n    total = cells[9]\n\nCheck it [1].", [1]],
    ["after a fenced code block", "```\nx = 1\n```\n    total = cells[9]\n\nCheck it [1].", [1]],
    ["after a thematic break", "---\n    total = cells[9]\n\nCheck it [1].", [1]],
    ["inside a list item", "- Step one [1]\n\n      total = cells[9]\n\nCheck it [2].", [1, 2]],
    [
      "with Vietnamese prose and inline code",
      "Phí thành viên dùng `values[9]` trong bảng [1].",
      [1],
    ],
  ])(
    "preserves code blocks %s using CommonMark parsing",
    async (_label, answer, expectedCitations) => {
      const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});
      const out = await checkCitationsStep.run(makeCtx({ chunks: makeChunks(2), answer }));

      expect(out.answer).toBe(answer);
      expect(out.citations.map((c) => c.number)).toEqual(expectedCitations);
      expect(warnSpy).not.toHaveBeenCalled();
    },
  );

  it("handles multi-line indented code blocks and still checks list continuations and paragraph continuations", async () => {
    const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});

    // Multi-line indented code block with internal blank line and tab indent.
    const multiIndented = "Example:\n\n    first = cells[1]\n\n\tsecond = cells[9]\n\nSee [2].";
    const multiOut = await checkCitationsStep.run(
      makeCtx({ chunks: makeChunks(2), answer: multiIndented }),
    );
    expect(multiOut.answer).toBe(multiIndented);
    // [1] inside the indented code block must not be extracted as a citation.
    expect(multiOut.citations.map((c) => c.number)).toEqual([2]);
    expect(warnSpy).not.toHaveBeenCalled();

    // Indented continuation inside a list is prose, so out-of-range [9] is still stripped.
    const listContinuation = "- First item [1]\n\n    Continuation text [9].";
    const listOut = await checkCitationsStep.run(
      makeCtx({ chunks: makeChunks(2), answer: listContinuation }),
    );
    expect(listOut.answer).toBe("- First item [1]\n\n    Continuation text.");
    expect(warnSpy).toHaveBeenCalledWith("chat.invalid_citations_dropped", {
      droppedNumbers: [9],
      droppedCount: 1,
      retrievedCount: 2,
    });

    // Indented line without a preceding blank line cannot interrupt a paragraph.
    const paraContinuation = "Paragraph line [1]\n    continued line [8].";
    const paraOut = await checkCitationsStep.run(
      makeCtx({ chunks: makeChunks(2), answer: paraContinuation }),
    );
    expect(paraOut.answer).toBe("Paragraph line [1]\n    continued line.");
  });

  it("passes through not_available replies unchanged", async () => {
    const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const ctx = makeCtx({
      outcome: "not_available",
      answer: "I could not find this in the club documents.",
      citations: [],
    });

    const out = await checkCitationsStep.run(ctx);

    expect(out).toBe(ctx);
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
