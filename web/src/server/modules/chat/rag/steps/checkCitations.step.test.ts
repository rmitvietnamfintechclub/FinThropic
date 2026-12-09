import { afterEach, describe, expect, it, vi } from "vitest";
import { logger } from "@/server/utils/logger";
import type { RagChunk, RagContext } from "../types";
import { checkCitationsStep, isFactClaim, markUncitedFactBlocks } from "./checkCitations.step";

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

describe("checkCitationsStep fact-block marking (PBI-010.3 #89)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("AC3 & Do #3: marks an uncited bullet with a date as noSource without removing it, and skips headings", async () => {
    const infoSpy = vi.spyOn(logger, "info").mockImplementation(() => {});
    const answer = [
      "## 2026 Budget Rules",
      "",
      "The steps are:",
      "",
      "- Submit budget requests by 15 March 2026.",
      "- Forms are reviewed online [1].",
    ].join("\n");

    const out = await checkCitationsStep.run(makeCtx({ chunks: makeChunks(2), answer }));

    expect(out.answer).toBe(answer);
    expect(out.answerBlocks).toEqual([
      { kind: "heading", text: "## 2026 Budget Rules", noSource: false },
      { kind: "paragraph", text: "The steps are:", noSource: false },
      {
        kind: "list_item",
        text: "Submit budget requests by 15 March 2026.",
        noSource: true,
      },
      { kind: "list_item", text: "Forms are reviewed online [1].", noSource: false },
    ]);
    expect(infoSpy).toHaveBeenCalledWith("chat.no_source_blocks", {
      totalBlocks: 4,
      proseBlocks: 3,
      markedBlocks: 1,
      markedRate: 0.3333,
    });
  });

  it.each([
    "The steps are:",
    "Here are the guidelines:",
    "Các bước thực hiện như sau:",
    "Step 1:",
    "Bước 2:",
    "Step 1: Open the registration portal.",
    "Bước 1: Mở biểu mẫu đăng ký.",
    "Note: Follow the steps below.",
    "• Follow the steps below.",
    "[ ] Open the portal online.",
    '"Follow these steps." Then wait for review.',
    "(See below.) Please apply online.",
    "Please read the instructions below  \nFollow the steps carefully.",
    "Đây là bước thứ hai.",
    "You may submit a form online.",
    "Please contact the club if you need help.",
  ])("leaves non-fact guidance and lead-in text unmarked: %s", (text) => {
    expect(isFactClaim(text)).toBe(false);
    expect(markUncitedFactBlocks(text, 2)).toEqual([{ kind: "paragraph", text, noSource: false }]);
  });

  it.each([
    ["number", "The membership fee is 200,000."],
    ["English weekday and schedule", "Members meet every Friday."],
    ["contextual month", "Applications close in May."],
    ["Vietnamese date and schedule", "Họp định kỳ vào thứ Sáu hàng tuần."],
    ["Vietnamese contextual lowercase weekday", "Buổi họp diễn ra vào thứ hai."],
    ["English written quantity", "Requests require two weeks of notice."],
    [
      "English compound written quantity",
      "Requires fourteen days of notice and sixty percent approval.",
    ],
    ["Vietnamese written quantity", "Cần tối thiểu hai tuần thông báo trước."],
    ["Vietnamese compound written quantity", "Cần hai mươi ngày thông báo trước."],
    ["single-word proper noun mid-sentence", "Submit forms to the Treasurer."],
    ["possessive proper noun", "Follow the Treasurer's instructions."],
    ["hyphenated proper noun", "Submit to the Co-Treasurer."],
    ["PascalCase brand name", "Submit forms to FinThropic."],
    ["PascalCase brand name at sentence start", "FinThropic stores club handbooks."],
    ["acronym entity", "EBMB approves executive budgets."],
    ["Vietnamese multi-word proper noun", "Nguyễn Văn An phụ trách duyệt chi."],
    ["inline step label with factual date", "Step 1: Submit requests by 15 March."],
  ])("marks uncited factual claims with %s signal", (_signal, text) => {
    expect(isFactClaim(text)).toBe(true);
    expect(markUncitedFactBlocks(text, 2)).toEqual([{ kind: "paragraph", text, noSource: true }]);
  });

  it("exempts fact blocks with valid citations and marks them after #88 strips invalid markers", async () => {
    vi.spyOn(logger, "info").mockImplementation(() => {});
    const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});

    const validOut = await checkCitationsStep.run(
      makeCtx({ chunks: makeChunks(2), answer: "The fee is 200,000 VND [1]." }),
    );
    expect(validOut.answerBlocks).toEqual([
      { kind: "paragraph", text: "The fee is 200,000 VND [1].", noSource: false },
    ]);
    expect(warnSpy).not.toHaveBeenCalled();

    const invalidOut = await checkCitationsStep.run(
      makeCtx({ chunks: makeChunks(2), answer: "The fee is 200,000 VND [7]." }),
    );
    expect(invalidOut.answer).toBe("The fee is 200,000 VND.");
    expect(invalidOut.citations).toEqual([]);
    expect(invalidOut.answerBlocks).toEqual([
      { kind: "paragraph", text: "The fee is 200,000 VND.", noSource: true },
    ]);
    expect(warnSpy).toHaveBeenCalledWith("chat.invalid_citations_dropped", {
      droppedNumbers: [7],
      droppedCount: 1,
      retrievedCount: 2,
    });
  });

  it("handles ordered lists, nested lists, code blocks, inline code, and links accurately", () => {
    const ordered = "1. Submit the form online.\n2. Submit before 15 March 2026.";
    expect(markUncitedFactBlocks(ordered, 2)).toEqual([
      { kind: "list_item", text: "Submit the form online.", noSource: false },
      { kind: "list_item", text: "Submit before 15 March 2026.", noSource: true },
    ]);

    const nested = [
      "- Funding deadlines:",
      "  - Submit requests by 15 March 2026.",
      "  - Review happens online [1].",
    ].join("\n");
    expect(markUncitedFactBlocks(nested, 2)).toEqual([
      { kind: "list_item", text: "Funding deadlines:", noSource: false },
      { kind: "list_item", text: "Submit requests by 15 March 2026.", noSource: true },
      { kind: "list_item", text: "Review happens online [1].", noSource: false },
    ]);

    const codeAnswer = [
      "Use `arr[1]` for 2026.",
      "",
      "```python",
      "x = 2026",
      "```",
      "",
      "    limit = 500",
    ].join("\n");
    expect(markUncitedFactBlocks(codeAnswer, 2)).toEqual([
      { kind: "paragraph", text: "Use `arr[1]` for 2026.", noSource: true },
      { kind: "code", text: "```python\nx = 2026\n```", noSource: false },
      { kind: "code", text: "limit = 500", noSource: false },
    ]);

    const urlLink = "Read [the guide](https://example.com/2026/rules) before applying.";
    expect(markUncitedFactBlocks(urlLink, 2)).toEqual([
      { kind: "paragraph", text: urlLink, noSource: false },
    ]);

    const numericLinkLabel = "Read [2026 guide](https://example.com) before applying.";
    expect(markUncitedFactBlocks(numericLinkLabel, 2)).toEqual([
      { kind: "paragraph", text: numericLinkLabel, noSource: true },
    ]);

    const multilineAndQuote = [
      "- General guidance\n  Check the website.",
      "",
      "> The fee is 200,000 VND.",
    ].join("\n");
    expect(markUncitedFactBlocks(multilineAndQuote, 2)).toEqual([
      { kind: "list_item", text: "General guidance\n  Check the website.", noSource: false },
      { kind: "paragraph", text: "The fee is 200,000 VND.", noSource: true },
    ]);
  });

  it("logs marked block telemetry without leaking question, answer, or chunk text, and skips not_available", async () => {
    const infoSpy = vi.spyOn(logger, "info").mockImplementation(() => {});

    const answeredOut = await checkCitationsStep.run(
      makeCtx({
        chunks: makeChunks(2),
        answer: "The budget is 500,000 VND.",
      }),
    );
    expect(answeredOut.answerBlocks?.[0]?.noSource).toBe(true);
    expect(infoSpy).toHaveBeenCalledTimes(1);
    expect(infoSpy).toHaveBeenCalledWith("chat.no_source_blocks", {
      totalBlocks: 1,
      proseBlocks: 1,
      markedBlocks: 1,
      markedRate: 1,
    });
    const serializedLog = JSON.stringify(infoSpy.mock.calls);
    expect(serializedLog).not.toContain("Confidential member question");
    expect(serializedLog).not.toContain("500,000");
    expect(serializedLog).not.toContain("Secret body text");

    infoSpy.mockClear();
    const headingOnlyOut = await checkCitationsStep.run(
      makeCtx({
        chunks: makeChunks(1),
        answer: "## Summary\n\n```ts\nconst x = 1;\n```",
      }),
    );
    expect(headingOnlyOut.answerBlocks).toEqual([
      { kind: "heading", text: "## Summary", noSource: false },
      { kind: "code", text: "```ts\nconst x = 1;\n```", noSource: false },
    ]);
    expect(infoSpy).toHaveBeenCalledWith("chat.no_source_blocks", {
      totalBlocks: 2,
      proseBlocks: 0,
      markedBlocks: 0,
      markedRate: 0,
    });

    infoSpy.mockClear();
    const emptyOut = await checkCitationsStep.run(
      makeCtx({ chunks: [], answer: "", citations: [] }),
    );
    expect(emptyOut.answerBlocks).toEqual([]);
    expect(infoSpy).toHaveBeenCalledWith("chat.no_source_blocks", {
      totalBlocks: 0,
      proseBlocks: 0,
      markedBlocks: 0,
      markedRate: 0,
    });

    infoSpy.mockClear();
    const fallbackCtx = makeCtx({
      outcome: "not_available",
      answer: "I could not find this in the club documents.",
      citations: [],
    });
    const fallbackOut = await checkCitationsStep.run(fallbackCtx);
    expect(fallbackOut.answerBlocks).toBeUndefined();
    expect(infoSpy).not.toHaveBeenCalled();
  });
});
