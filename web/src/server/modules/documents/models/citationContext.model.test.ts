import { describe, expect, it } from "vitest";
import { joinPlaceChunks, MAX_CONTEXT_CHARS } from "./citationContext.model";

const highlighted = (context: { text: string; passageStart: number; passageEnd: number }) =>
  context.text.slice(context.passageStart, context.passageEnd);

describe("joinPlaceChunks", () => {
  it("returns a single chunk as its own context, all of it highlighted", () => {
    const context = joinPlaceChunks([{ chunkIndex: 4, text: "Only text here." }], 4, "pdf");
    expect(context).toEqual({ text: "Only text here.", passageStart: 0, passageEnd: 15 });
  });

  it("removes the words a chunk repeats from the one before it", () => {
    // As ingest cuts: the second chunk starts with the last whole words of the first.
    const chunks = [
      { chunkIndex: 0, text: "Budget requests go to the Treasurer two weeks before the event." },
      { chunkIndex: 1, text: "two weeks before the event. The President approves large amounts." },
      {
        chunkIndex: 2,
        text: "approves large amounts. Sponsorship money is recorded in the ledger.",
      },
    ];
    const context = joinPlaceChunks(chunks, 1, "pdf");
    expect(context?.text).toBe(
      "Budget requests go to the Treasurer two weeks before the event. The President approves large amounts. Sponsorship money is recorded in the ledger.",
    );
    // The highlight is exactly the cited chunk as stored, overlap included.
    expect(context && highlighted(context)).toBe(chunks[1]?.text);
  });

  it("finds the overlap when ingest left the last word of the chunk before out of it", () => {
    // ingest/steps/chunk.py takes whole words up to the last space of the previous piece: when that
    // piece ended with a line break, its last word is not repeated.
    const chunks = [
      { chunkIndex: 0, text: "Budget requests go to the Treasurer two weeks early\nbefore" },
      {
        chunkIndex: 1,
        text: "the Treasurer two weeks early\nThe President approves large amounts.",
      },
    ];
    const context = joinPlaceChunks(chunks, 1, "pdf");
    expect(context?.text).toBe(
      "Budget requests go to the Treasurer two weeks early\nbefore\nThe President approves large amounts.",
    );
    expect(context && highlighted(context)).toBe(
      "the Treasurer two weeks early\nbefore\nThe President approves large amounts.",
    );
  });

  it("joins chunks with a new line when they share no overlap", () => {
    const chunks = [
      { chunkIndex: 0, text: "First paragraph." },
      { chunkIndex: 1, text: "Second paragraph." },
    ];
    const context = joinPlaceChunks(chunks, 1, "docx");
    expect(context).toEqual({
      text: "First paragraph.\nSecond paragraph.",
      passageStart: 17,
      passageEnd: 34,
    });
  });

  it("does not take a short chance match for overlap", () => {
    const chunks = [
      { chunkIndex: 0, text: "Rules apply to all of us" },
      { chunkIndex: 1, text: "us and them." },
    ];
    expect(joinPlaceChunks(chunks, 1, "pdf")?.text).toBe("Rules apply to all of us\nus and them.");
  });

  it("sorts the chunks by their index first", () => {
    const context = joinPlaceChunks(
      [
        { chunkIndex: 8, text: "Second." },
        { chunkIndex: 7, text: "First." },
      ],
      8,
      "pdf",
    );
    expect(context?.text).toBe("First.\nSecond.");
    expect(context && highlighted(context)).toBe("Second.");
  });

  it("shows a spreadsheet header once and highlights the cited rows", () => {
    const header = "[Budget, rows 2-40] Item | Team | Amount";
    const chunks = [
      { chunkIndex: 0, text: `${header}\nRow 2: Pens | Events | 100\nRow 3: Paper | Events | 200` },
      { chunkIndex: 1, text: `${header}\nRow 3: Paper | Events | 200\nRow 4: Ink | Media | 300` },
    ];
    const context = joinPlaceChunks(chunks, 1, "xlsx");
    expect(context?.text).toBe(
      `${header}\nRow 2: Pens | Events | 100\nRow 3: Paper | Events | 200\nRow 4: Ink | Media | 300`,
    );
    expect(context && highlighted(context)).toBe(
      "Row 3: Paper | Events | 200\nRow 4: Ink | Media | 300",
    );
  });

  it("returns null rather than an empty highlight when the cited chunk has no text", () => {
    const chunks = [
      { chunkIndex: 0, text: "The treasurer signs every budget request." },
      { chunkIndex: 1, text: "" },
    ];
    expect(joinPlaceChunks(chunks, 1, "pdf")).toBeNull();
  });

  it("returns null when the cited chunk is not among its neighbours", () => {
    expect(joinPlaceChunks([{ chunkIndex: 0, text: "Other text." }], 3, "pdf")).toBeNull();
    expect(joinPlaceChunks([], 0, "pdf")).toBeNull();
  });

  it("cuts a long place around the passage and marks the cuts", () => {
    const filler = (word: string, count: number) =>
      Array.from({ length: count }, () => word).join(" ");
    const chunks = [
      { chunkIndex: 0, text: filler("before", 2000) },
      { chunkIndex: 1, text: "THE CITED PASSAGE." },
      { chunkIndex: 2, text: filler("after", 2000) },
    ];
    const context = joinPlaceChunks(chunks, 1, "docx");
    expect(context).not.toBeNull();
    if (!context) return;
    expect(context.text.length).toBeLessThanOrEqual(MAX_CONTEXT_CHARS + 2);
    expect(context.text.startsWith("…")).toBe(true);
    expect(context.text.endsWith("…")).toBe(true);
    expect(highlighted(context)).toBe("THE CITED PASSAGE.");
  });
});
