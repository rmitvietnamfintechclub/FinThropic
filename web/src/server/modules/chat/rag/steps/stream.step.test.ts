import { describe, expect, it } from "vitest";
import { FALLBACK_REPLY, FALLBACK_REPLY_VI } from "../../constants/chat.constants";
import type { CitationChunkInput } from "../citations";
import type { RagContext } from "../types";
import { checkCitationsStep } from "./checkCitations.step";
import { CitationStreamFilter, formatNdjsonEvent } from "./stream.step";

function runFilter(
  chunks: string[],
  chunksOrCount: number | readonly CitationChunkInput[],
): {
  deltas: string[];
  joined: string;
  maxHoldbackChars: number;
} {
  const filter = new CitationStreamFilter(chunksOrCount);
  const deltas: string[] = [];
  for (const chunk of chunks) {
    const out = filter.push(chunk);
    if (out.length > 0) deltas.push(out);
  }
  const tail = filter.flush();
  if (tail.length > 0) deltas.push(tail);
  return { deltas, joined: deltas.join(""), maxHoldbackChars: filter.maxHoldbackChars };
}

function charChunks(text: string): string[] {
  return [...text];
}

describe("CitationStreamFilter (PBI-028.1 #405)", () => {
  it("streams normal text and valid citations immediately with minimal holdback", () => {
    const text = "The membership fee is 50,000 VND per semester [1].";
    const { deltas, joined, maxHoldbackChars } = runFilter(charChunks(text), 3);

    expect(joined).toBe(text);
    expect(deltas.length).toBeGreaterThan(5);
    // Only `" [1"` (3 chars) is held back while waiting for `]`.
    expect(maxHoldbackChars).toBeLessThanOrEqual(4);
  });

  it("AC2: never emits an out-of-range citation number in any delta (single-char and split chunks)", async () => {
    const raw = "The fee is 50,000 VND [1]. Secret bonus [7].";
    for (const pieces of [
      charChunks(raw),
      ["The fee is 50,000 VND ", "[", "1", "]. Secret bonus ", "[", "7", "]."],
      ["The fee is 50,000 VND [1]. Secret bonus [7", "]."],
    ]) {
      const { deltas, joined } = runFilter(pieces, 3);
      for (const delta of deltas) {
        expect(delta).not.toContain("[7]");
        expect(delta).not.toContain("7");
      }
      expect(joined).toBe("The fee is 50,000 VND [1]. Secret bonus.");

      // Must match checkCitationsStep output identically.
      const checked = await checkCitationsStep.run({
        question: "q",
        history: [],
        chunks: [1, 2, 3].map((n) => ({
          chunkId: `c${n}`,
          documentName: "handbook.pdf",
          text: "t",
          page: n,
          score: 0.9,
        })),
        citations: [],
        answer: raw,
        outcome: "answered",
        timings: {},
      });
      expect(joined).toBe(checked.answer);
    }
  });

  it("AC2: prunes only the invalid number in a mixed list [1, 9] so 9 never streams", () => {
    const raw = "Both rules apply [1, 9] to new members.";
    const { deltas, joined } = runFilter(charChunks(raw), 3);
    for (const delta of deltas) {
      expect(delta).not.toContain("9");
    }
    expect(joined).toBe("Both rules apply [1] to new members.");
  });

  it("AC2: strips an invalid citation at the very end of the stream and at line start", () => {
    const trailing = runFilter(charChunks("Membership is free [9]"), 2);
    expect(trailing.joined).toBe("Membership is free");
    for (const delta of trailing.deltas) expect(delta).not.toContain("9");

    const lineStart = runFilter(charChunks("[0] Next line stays."), 2);
    expect(lineStart.joined).toBe("Next line stays.");
    for (const delta of lineStart.deltas) expect(delta).not.toContain("[0]");
  });

  it("preserves array subscripts inside inline code spans and fenced code blocks", () => {
    const raw = "Use `cells[9]` and:\n```ts\nconst x = items[12];\n```\nSee rules [1] and [9].";
    const { deltas, joined } = runFilter(charChunks(raw), 2);
    expect(joined).toBe(
      "Use `cells[9]` and:\n```ts\nconst x = items[12];\n```\nSee rules [1] and.",
    );
    expect(deltas.join("")).toContain("`cells[9]`");
    expect(deltas.join("")).toContain("items[12]");
  });

  it("flushes non-citation brackets like Markdown links without waiting for closing bracket", () => {
    const filter = new CitationStreamFilter(2);
    expect(filter.push("See [h")).toBe("See [h");
    expect(filter.push("andbook](https://example.com) [1].")).toBe(
      "andbook](https://example.com) [1].",
    );
    expect(filter.flush()).toBe("");
  });

  it.each([
    FALLBACK_REPLY,
    FALLBACK_REPLY.slice(0, -1),
    `"${FALLBACK_REPLY}"`,
    `${FALLBACK_REPLY} [1]`,
    FALLBACK_REPLY_VI,
    FALLBACK_REPLY_VI.normalize("NFD"),
    FALLBACK_REPLY_VI.slice(0, -1),
    `"${FALLBACK_REPLY_VI}"`,
    `${FALLBACK_REPLY_VI} [1]`,
  ])(
    "Rules (#404, #424): suppresses every delta when the model emits either fallback reply (%s)",
    (reply) => {
      const { deltas, joined } = runFilter(charChunks(reply), 2);
      expect(deltas).toEqual([]);
      expect(joined).toBe("");
    },
  );

  it("streams normally when an answer starts with 'I ' or 'Mình ' and diverges from fallback", () => {
    for (const text of ["I recommend reading page 2 [1].", "Mình khuyên bạn xem trang 2 [1]."]) {
      const { deltas, joined } = runFilter(charChunks(text), 2);
      expect(joined).toBe(text);
      expect(deltas.length).toBeGreaterThan(3);
    }
  });

  it("preserves numeric Markdown links [7](url) and [1, 7](url) identically to checkCitationsStep", async () => {
    const raw = "See [7](https://example.com) and [1, 7](https://example.com) plus rumor [7].";
    const { joined } = runFilter(charChunks(raw), 2);
    const checked = await checkCitationsStep.run({
      question: "q",
      history: [],
      chunks: [1, 2].map((n) => ({
        chunkId: `c${n}`,
        documentName: "handbook.pdf",
        text: "t",
        page: n,
        score: 0.9,
      })),
      citations: [],
      answer: raw,
      outcome: "answered",
      timings: {},
    });
    expect(joined).toBe(checked.answer);
    expect(joined).toBe("See [7](https://example.com) and [1, 7](https://example.com) plus rumor.");
  });

  it.each([
    ["consecutive invalid before period", "Hello [7][8].", "Hello."],
    ["invalid then valid adjacent", "Hello [7][1].", "Hello [1]."],
    ["consecutive invalid before word", "Hello [7][8] world.", "Hello world."],
    ["spaced invalid citations", "Hello [7] [8].", "Hello."],
    [
      "line-start invalid followed by multiple spaces",
      "[7]   Next line stays.",
      "Next line stays.",
    ],
    ["nested brackets around invalid citation", "Value [[7]] stays [1].", "Value [] stays [1]."],
    [
      "unclosed backtick before invalid citation",
      "Here is a `typo and rumor [7].",
      "Here is a `typo and rumor.",
    ],
    [
      "unclosed backtick across paragraph break",
      "Here is a `typo [7].\n\nSecond paragraph [1].",
      "Here is a `typo.\n\nSecond paragraph [1].",
    ],
    [
      "long citation list over 32 characters",
      "Rules apply [1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 7, 8].",
      "Rules apply [1, 2].",
    ],
    [
      "brackets with leading and trailing spaces",
      "Keep [ 7 ] literal and drop [7].",
      "Keep [ 7 ] literal and drop.",
    ],
  ])("matches checkCitationsStep char-by-char on edge case: %s", async (_label, raw, expected) => {
    const { deltas, joined } = runFilter(charChunks(raw), 2);
    for (const delta of deltas) {
      expect(delta).not.toContain("[7]");
      expect(delta).not.toContain("[8]");
    }
    const checked = await checkCitationsStep.run({
      question: "q",
      history: [],
      chunks: [1, 2].map((n) => ({
        chunkId: `c${n}`,
        documentName: "handbook.pdf",
        text: "t",
        page: n,
        score: 0.9,
      })),
      citations: [],
      answer: raw,
      outcome: "answered",
      timings: {},
    });
    expect(joined).toBe(expected);
    expect(joined).toBe(checked.answer);
  });

  describe("section merging and gap-free renumbering parity (#457)", () => {
    const sectionChunks: CitationChunkInput[] = [
      {
        chunkId: "chunk-1",
        documentId: "doc-policy",
        documentName: "Policy.docx",
        page: null,
        section: "3.2 Budget",
      },
      {
        chunkId: "chunk-2",
        documentId: "doc-policy",
        documentName: "Policy.docx",
        page: null,
        section: " 3.2   BUDGET ",
      },
      {
        chunkId: "chunk-3",
        documentId: "doc-policy",
        documentName: "Policy.docx",
        page: null,
        section: "4 Governance",
      },
    ];

    function checkedCtx(answer: string): RagContext {
      return {
        question: "q",
        history: [],
        chunks: sectionChunks.map((chunk) => ({
          chunkId: chunk.chunkId,
          documentId: chunk.documentId ?? "doc-policy",
          documentName: chunk.documentName,
          text: "t",
          page: chunk.page,
          section: chunk.section ?? "",
          score: 0.9,
        })),
        citations: [],
        answer,
        outcome: "answered",
        timings: {},
      };
    }

    it.each([
      ["See [1][2].", "See [1]."],
      ["See [1][7][2].", "See [1]."],
      ["See [1][2][3].", "See [1][2]."],
      ["See [1, 2].", "See [1]."],
      ["See [3] ... [1].", "See [1] ... [2]."],
      ["See [2](https://example.com) then [2].", "See [2](https://example.com) then [1]."],
    ])("matches checkCitationsStep char-by-char on %s", async (raw, expected) => {
      const { deltas, joined } = runFilter(charChunks(raw), sectionChunks);
      const checked = await checkCitationsStep.run(checkedCtx(raw));
      expect(joined).toBe(expected);
      expect(joined).toBe(checked.answer);
      if (raw.includes("(https://")) {
        expect(deltas.join("")).not.toContain("[2](https://example.com) then [2]");
      }
    });

    it("waits for the ( lookahead before assigning a source number to a Markdown link label", () => {
      const filter = new CitationStreamFilter(sectionChunks);
      const deltas: string[] = [];
      for (const piece of ["See [2]", "(https://example.com) ", "then [2", "]."]) {
        const out = filter.push(piece);
        if (out.length > 0) deltas.push(out);
      }
      const tail = filter.flush();
      if (tail.length > 0) deltas.push(tail);
      expect(deltas.join("")).toBe("See [2](https://example.com) then [1].");
    });

    describe("indented code block parity", () => {
      const pageChunks: CitationChunkInput[] = [
        {
          chunkId: "page-1",
          documentId: "doc-handbook",
          documentName: "handbook.pdf",
          page: 1,
        },
        {
          chunkId: "page-2",
          documentId: "doc-handbook",
          documentName: "handbook.pdf",
          page: 2,
        },
      ];

      function pageCtx(answer: string): RagContext {
        return {
          question: "q",
          history: [],
          chunks: pageChunks.map((chunk) => ({
            chunkId: chunk.chunkId,
            documentId: chunk.documentId ?? "doc-handbook",
            documentName: chunk.documentName,
            text: "t",
            page: chunk.page,
            score: 0.9,
          })),
          citations: [],
          answer,
          outcome: "answered",
          timings: {},
        };
      }

      async function expectParity(
        raw: string,
        pieces: string[],
        expected: string,
        chunks: CitationChunkInput[],
        makeContext: (answer: string) => RagContext,
      ): Promise<void> {
        const { joined } = runFilter(pieces, chunks);
        const checked = await checkCitationsStep.run(makeContext(raw));
        expect(joined).toBe(expected);
        expect(joined).toBe(checked.answer);
      }

      it("ignores citations inside 4-space indented code blocks on single-char and split chunks", async () => {
        const raw = "Example:\n\n    first = cells[1]\n\nSee [2].";
        const expected = "Example:\n\n    first = cells[1]\n\nSee [1].";

        await expectParity(raw, charChunks(raw), expected, pageChunks, pageCtx);
        await expectParity(
          raw,
          ["Example:\n\n    first = cells[", "1]\n\nSee [", "2]."],
          expected,
          pageChunks,
          pageCtx,
        );
      });

      it("matches checkCitationsStep on multi-line indented code blocks with blank lines and tabs", async () => {
        const raw = "Example:\n\n    first = cells[1]\n\n\tsecond = cells[9]\n\nSee [2].";
        const expected = "Example:\n\n    first = cells[1]\n\n\tsecond = cells[9]\n\nSee [1].";

        await expectParity(raw, charChunks(raw), expected, pageChunks, pageCtx);
      });

      it("matches checkCitationsStep on a tab-indented code block", async () => {
        const raw = "Example:\n\n\tfirst = cells[1]\n\nSee [2].";
        const expected = "Example:\n\n\tfirst = cells[1]\n\nSee [1].";

        await expectParity(raw, charChunks(raw), expected, pageChunks, pageCtx);
      });

      it("treats indented text inside a list item as prose, not code", async () => {
        const raw = "- First item [1]\n\n    Continuation [2].";
        const expected = "- First item [1]\n\n    Continuation [1].";

        await expectParity(raw, charChunks(raw), expected, sectionChunks, checkedCtx);
      });

      it("strips an out-of-range citation in an indented list continuation like checkCitationsStep", async () => {
        const raw = "- First item [1]\n\n    Continuation text [9].";
        const expected = "- First item [1]\n\n    Continuation text.";

        await expectParity(raw, charChunks(raw), expected, pageChunks, pageCtx);
      });

      it.each([
        ["after a heading", "## Formula\n    total = cells[9]\n\nCheck it [1]."],
        ["after a fenced code block", "```\nx = 1\n```\n    total = cells[9]\n\nCheck it [1]."],
        ["after a thematic break", "---\n    total = cells[9]\n\nCheck it [1]."],
        [
          "inside a list item with 6 spaces",
          "- Step one [1]\n\n      total = cells[9]\n\nCheck it [2].",
        ],
      ])("matches checkCitationsStep on an indented code block %s", async (_label, raw) => {
        await expectParity(raw, charChunks(raw), raw, pageChunks, pageCtx);
      });

      it("keeps a paragraph continuation as prose when it is indented 4 spaces", async () => {
        const raw = "Paragraph line [1]\n    continued line [8].";
        const expected = "Paragraph line [1]\n    continued line.";

        await expectParity(raw, charChunks(raw), expected, pageChunks, pageCtx);
      });
    });
  });
});

describe("formatNdjsonEvent", () => {
  it("encodes valid delta and done lines ending with newline", () => {
    const deltaLine = formatNdjsonEvent({ type: "delta", text: "Hello " });
    expect(deltaLine).toBe('{"type":"delta","text":"Hello "}\n');

    const doneLine = formatNdjsonEvent({
      type: "done",
      answer: {
        text: "Hello [1].",
        citations: [
          {
            number: 1,
            chunkId: "0b7c1a52-9a3e-4f43-8d0e-6f1d2c3b4a51",
            documentName: "handbook.pdf",
            page: 1,
          },
        ],
        outcome: "answered",
        requestId: "req-1",
      },
    });
    expect(doneLine.endsWith("\n")).toBe(true);
    expect(JSON.parse(doneLine)).toMatchObject({ type: "done", answer: { outcome: "answered" } });
  });
});
