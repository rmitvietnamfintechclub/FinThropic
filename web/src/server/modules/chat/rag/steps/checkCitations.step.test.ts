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
    expect(multiOut.answer).toBe(
      "Example:\n\n    first = cells[1]\n\n\tsecond = cells[9]\n\nSee [1].",
    );
    // [1] inside the indented code block must not be extracted as a citation.
    expect(multiOut.citations.map((c) => c.number)).toEqual([1]);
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

describe("checkCitationsStep section merging and gap-free renumbering (#457)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function sectionChunk(chunkId: string, section: string, overrides: Partial<RagChunk> = {}) {
    return {
      chunkId,
      documentId: "doc-policy",
      documentName: "Policy.docx",
      text: `Secret ${chunkId}`,
      page: null,
      section,
      score: 0.9,
      ...overrides,
    } satisfies RagChunk;
  }

  it("merges two chunks of one section into one source and keeps the first-cited chunkId", async () => {
    const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const infoSpy = vi.spyOn(logger, "info").mockImplementation(() => {});
    const chunks = [
      sectionChunk("chunk-1", "3.2 Budget"),
      sectionChunk("chunk-2", "  3.2   BUDGET "),
    ];

    const out = await checkCitationsStep.run(
      makeCtx({
        chunks,
        answer: "Budget needs approval [1]. The treasurer signs [2].",
      }),
    );

    expect(out.answer).toBe("Budget needs approval [1]. The treasurer signs [1].");
    expect(out.citations).toEqual([
      {
        number: 1,
        chunkId: "chunk-1",
        documentName: "Policy.docx",
        page: null,
        section: "3.2 Budget",
        label: "section 3.2 Budget",
      },
    ]);
    expect(warnSpy).not.toHaveBeenCalled();
    expect(infoSpy).toHaveBeenCalledTimes(1);
  });

  it("renumbers [1][3] to [1][2] when chunks 1 and 2 share a section", async () => {
    vi.spyOn(logger, "info").mockImplementation(() => {});
    const chunks = [
      sectionChunk("chunk-1", "3.2 Budget"),
      sectionChunk("chunk-2", "3.2 Budget"),
      sectionChunk("chunk-3", "4 Governance"),
    ];

    const out = await checkCitationsStep.run(makeCtx({ chunks, answer: "See [1][3]." }));

    expect(out.answer).toBe("See [1][2].");
    expect(out.citations.map((c) => [c.number, c.chunkId])).toEqual([
      [1, "chunk-1"],
      [2, "chunk-3"],
    ]);
  });

  it("renumbers [3] ... [1] to [1] ... [2] in order of first appearance", async () => {
    vi.spyOn(logger, "info").mockImplementation(() => {});
    const out = await checkCitationsStep.run(
      makeCtx({ chunks: makeChunks(3), answer: "First [3]. Second [1]." }),
    );

    expect(out.answer).toBe("First [1]. Second [2].");
    expect(out.citations.map((c) => [c.number, c.chunkId])).toEqual([
      [1, "chunk-3"],
      [2, "chunk-1"],
    ]);
  });

  it.each([
    ["[1][2]", "[1]"],
    ["[1][7][2]", "[1]"],
    ["[1][2][3]", "[1][2]"],
    ["[1, 2]", "[1]"],
    ["[1, 3]", "[1, 2]"],
    ["[3][1]", "[1][2]"],
  ])("deduplicates contiguous bracket runs and comma lists: %s -> %s", async (raw, expected) => {
    const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});
    vi.spyOn(logger, "info").mockImplementation(() => {});
    const chunks = [
      sectionChunk("chunk-1", "Section A"),
      sectionChunk("chunk-2", "Section A"),
      sectionChunk("chunk-3", "Section B"),
      sectionChunk("chunk-4", "Section C"),
      sectionChunk("chunk-5", "Section D"),
      sectionChunk("chunk-6", "Section E"),
      sectionChunk("chunk-7", "Section A"),
    ];

    const out = await checkCitationsStep.run(makeCtx({ chunks, answer: `See ${raw}.` }));

    expect(out.answer).toBe(`See ${expected}.`);
    expect(out.citations.map((c) => c.number)).toEqual(
      Array.from({ length: out.citations.length }, (_, idx) => idx + 1),
    );
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("leaves Markdown links untouched and does not let them consume source number 1", async () => {
    vi.spyOn(logger, "info").mockImplementation(() => {});
    const chunks = [sectionChunk("chunk-1", "Section A"), sectionChunk("chunk-2", "Section B")];

    const out = await checkCitationsStep.run(
      makeCtx({
        chunks,
        answer: "See [2](https://example.com) then [2].",
      }),
    );

    expect(out.answer).toBe("See [2](https://example.com) then [1].");
    expect(out.citations).toEqual([
      {
        number: 1,
        chunkId: "chunk-2",
        documentName: "Policy.docx",
        page: null,
        section: "Section B",
        label: "Section B",
      },
    ]);
  });

  it("keeps distinct spreadsheet row blocks separate while merging split pieces of one row block", async () => {
    vi.spyOn(logger, "info").mockImplementation(() => {});
    const chunks: RagChunk[] = [
      {
        chunkId: "sheet-wide-1",
        documentId: "doc-budget",
        documentName: "Budget.xlsx",
        text: "[Events, rows 2-21]\nEvent | Budget",
        page: null,
        sheet: "Events",
        row: 2,
        rowEnd: 21,
        score: 0.9,
      },
      {
        chunkId: "sheet-wide-2",
        documentId: "doc-budget",
        documentName: "Budget.xlsx",
        text: "[Events, rows 2-21]\nMore columns",
        page: null,
        sheet: " events ",
        row: 2,
        score: 0.8,
      },
      {
        chunkId: "sheet-next",
        documentId: "doc-budget",
        documentName: "Budget.xlsx",
        text: "[Events, rows 22-41]\nNext block",
        page: null,
        sheet: "Events",
        row: 22,
        rowEnd: 41,
        score: 0.7,
      },
    ];

    const out = await checkCitationsStep.run(
      makeCtx({
        chunks,
        answer: "Wide block [1][2]. Next block [3].",
      }),
    );

    expect(out.answer).toBe("Wide block [1]. Next block [2].");
    expect(out.citations).toEqual([
      {
        number: 1,
        chunkId: "sheet-wide-1",
        documentName: "Budget.xlsx",
        page: null,
        sheet: "Events",
        row: 2,
        label: "sheet Events, rows 2 to 21",
      },
      {
        number: 2,
        chunkId: "sheet-next",
        documentName: "Budget.xlsx",
        page: null,
        sheet: "Events",
        row: 22,
        label: "sheet Events, rows 22 to 41",
      },
    ]);
  });

  it("merges headingless DOCX chunks with all location fields null per document", async () => {
    vi.spyOn(logger, "info").mockImplementation(() => {});
    const chunks: RagChunk[] = [
      {
        chunkId: "docx-intro-1",
        documentId: "doc-a",
        documentName: "Policy.docx",
        text: "First paragraph.",
        page: null,
        score: 0.9,
      },
      {
        chunkId: "docx-intro-2",
        documentId: "doc-a",
        documentName: "Policy.docx",
        text: "Second paragraph.",
        page: null,
        section: null,
        sheet: null,
        row: null,
        score: 0.8,
      },
      {
        chunkId: "docx-other",
        documentId: "doc-b",
        documentName: "Policy.docx",
        text: "Other document.",
        page: null,
        score: 0.7,
      },
    ];

    const out = await checkCitationsStep.run(
      makeCtx({
        chunks,
        answer: "Intro [1]. More intro [2]. Other doc [3].",
      }),
    );

    expect(out.answer).toBe("Intro [1]. More intro [1]. Other doc [2].");
    expect(out.citations).toEqual([
      {
        number: 1,
        chunkId: "docx-intro-1",
        documentName: "Policy.docx",
        page: null,
      },
      {
        number: 2,
        chunkId: "docx-other",
        documentName: "Policy.docx",
        page: null,
      },
    ]);
  });

  it("keeps a real 'Start of document' heading separate from headingless null-location chunks", async () => {
    vi.spyOn(logger, "info").mockImplementation(() => {});
    const chunks: RagChunk[] = [
      {
        chunkId: "docx-intro-1",
        documentId: "doc-a",
        documentName: "Policy.docx",
        text: "First paragraph.",
        page: null,
        score: 0.9,
      },
      {
        chunkId: "docx-start-heading",
        documentId: "doc-a",
        documentName: "Policy.docx",
        text: "Start heading body.",
        page: null,
        section: "Start of document",
        score: 0.8,
      },
      {
        chunkId: "docx-intro-2",
        documentId: "doc-a",
        documentName: "Policy.docx",
        text: "Second paragraph.",
        page: null,
        score: 0.7,
      },
    ];

    const out = await checkCitationsStep.run(
      makeCtx({
        chunks,
        answer: "Intro [1]. Heading [2]. More intro [3].",
      }),
    );

    expect(out.answer).toBe("Intro [1]. Heading [2]. More intro [1].");
    expect(out.citations.map((c) => [c.number, c.chunkId])).toEqual([
      [1, "docx-intro-1"],
      [2, "docx-start-heading"],
    ]);
  });

  it("merges single-row rowEnd equal to row with missing rowEnd into one source", async () => {
    vi.spyOn(logger, "info").mockImplementation(() => {});
    const chunks: RagChunk[] = [
      {
        chunkId: "sheet-single-1",
        documentId: "doc-budget",
        documentName: "Budget.xlsx",
        text: "[Events, rows 5-5]\nEvent | Budget",
        page: null,
        sheet: "Events",
        row: 5,
        rowEnd: 5,
        score: 0.9,
      },
      {
        chunkId: "sheet-single-2",
        documentId: "doc-budget",
        documentName: "Budget.xlsx",
        text: "[Events, rows 5-5]\nMore columns",
        page: null,
        sheet: "Events",
        row: 5,
        score: 0.8,
      },
    ];

    const out = await checkCitationsStep.run(
      makeCtx({
        chunks,
        answer: "Single row [1][2].",
      }),
    );

    expect(out.answer).toBe("Single row [1].");
    expect(out.citations).toEqual([
      {
        number: 1,
        chunkId: "sheet-single-1",
        documentName: "Budget.xlsx",
        page: null,
        sheet: "Events",
        row: 5,
        label: "sheet Events, row 5",
      },
    ]);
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

  it("marks uncited GFM table rows individually after #88 strips invalid markers and excludes table headers from proseBlocks", async () => {
    const infoSpy = vi.spyOn(logger, "info").mockImplementation(() => {});
    const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});

    const tableAnswer = [
      "| Item | Fee (2026) |",
      "| --- | --- |",
      "| Membership | 200,000 VND [1] |",
      "| Workshop | 50,000 VND [7] |",
      "| Link | [1](https://example.com) guide for 2026 |",
      "| Formula | `x | 2026 [8] |",
    ].join("\n");

    const out = await checkCitationsStep.run(
      makeCtx({ chunks: makeChunks(2), answer: tableAnswer }),
    );

    expect(out.answer).toBe(
      [
        "| Item | Fee (2026) |",
        "| --- | --- |",
        "| Membership | 200,000 VND [1] |",
        "| Workshop | 50,000 VND |",
        "| Link | [1](https://example.com) guide for 2026 |",
        "| Formula | `x | 2026 |",
      ].join("\n"),
    );
    expect(out.citations.map((c) => c.number)).toEqual([1]);
    expect(out.answerBlocks).toEqual([
      { kind: "table_header", text: "| Item | Fee (2026) |", noSource: false },
      { kind: "table_row", text: "| Membership | 200,000 VND [1] |", noSource: false },
      { kind: "table_row", text: "| Workshop | 50,000 VND |", noSource: true },
      {
        kind: "table_row",
        text: "| Link | [1](https://example.com) guide for 2026 |",
        noSource: true,
      },
      { kind: "table_row", text: "| Formula | `x | 2026 |", noSource: true },
    ]);
    expect(warnSpy).toHaveBeenCalledWith("chat.invalid_citations_dropped", {
      droppedNumbers: [7, 8],
      droppedCount: 2,
      retrievedCount: 2,
    });
    expect(infoSpy).toHaveBeenCalledWith("chat.no_source_blocks", {
      totalBlocks: 5,
      proseBlocks: 4,
      markedBlocks: 3,
      markedRate: 0.75,
    });

    infoSpy.mockClear();
    warnSpy.mockClear();
    const headerOnly = ["| Item | Fee (2026) |", "| --- | --- |"].join("\n");
    const headerOut = await checkCitationsStep.run(
      makeCtx({ chunks: makeChunks(1), answer: headerOnly }),
    );
    expect(headerOut.answerBlocks).toEqual([
      { kind: "table_header", text: "| Item | Fee (2026) |", noSource: false },
    ]);
    expect(infoSpy).toHaveBeenCalledWith("chat.no_source_blocks", {
      totalBlocks: 1,
      proseBlocks: 0,
      markedBlocks: 0,
      markedRate: 0,
    });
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
