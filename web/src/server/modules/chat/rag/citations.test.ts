import { describe, expect, it } from "vitest";
import { buildCitation, extractCitationNumbers, stripMarkdownCodeBlocks } from "./citations";

describe("buildCitation (PBI-010.1 #87)", () => {
  it("AC1 TC1: builds a PDF citation with page and label", () => {
    const citation = buildCitation({
      chunkId: "chunk-pdf",
      documentName: "Club handbook.pdf",
      page: 3,
      text: "Membership fees are due each semester.",
    });

    expect(citation).toEqual({
      chunkId: "chunk-pdf",
      documentName: "Club handbook.pdf",
      page: 3,
      label: "page 3",
    });
  });

  it("AC1 TC1: builds a DOCX citation with section and label without duplicating 'section'", () => {
    const citation = buildCitation({
      chunkId: "chunk-docx",
      documentName: "Club policy.docx",
      page: null,
      section: "3.2 Budget",
      text: "Budget requests require approval.",
    });
    expect(citation).toEqual({
      chunkId: "chunk-docx",
      documentName: "Club policy.docx",
      page: null,
      section: "3.2 Budget",
      label: "section 3.2 Budget",
    });

    const alreadyPrefixed = buildCitation({
      chunkId: "chunk-docx-2",
      documentName: "Club policy.docx",
      page: null,
      section: "Section 4 Governance",
      text: "Elections run each year.",
    });
    expect(alreadyPrefixed.label).toBe("Section 4 Governance");
  });

  it("AC1 TC1: builds an XLSX citation with sheet and row range from text header or explicit rowEnd", () => {
    const fromHeader = buildCitation({
      chunkId: "chunk-xlsx",
      documentName: "Budget.xlsx",
      page: null,
      sheet: "Events",
      row: 4,
      text: "[Events, rows 4-9]\nEvent | Budget\nWorkshop | 500000",
    });
    expect(fromHeader).toEqual({
      chunkId: "chunk-xlsx",
      documentName: "Budget.xlsx",
      page: null,
      sheet: "Events",
      row: 4,
      label: "sheet Events, rows 4 to 9",
    });

    const fromExplicitRowEnd = buildCitation({
      chunkId: "chunk-xlsx-2",
      documentName: "Budget.xlsx",
      page: null,
      sheet: "Events",
      row: 4,
      rowEnd: 9,
      text: "Event | Budget",
    });
    expect(fromExplicitRowEnd.label).toBe("sheet Events, rows 4 to 9");

    const singleRow = buildCitation({
      chunkId: "chunk-xlsx-3",
      documentName: "Budget.xlsx",
      page: null,
      sheet: "Events",
      row: 4,
      text: "[Events, rows 4-4]\nEvent | Budget",
    });
    expect(singleRow.label).toBe("sheet Events, row 4");
  });

  it("AC1: builds a CSV citation with row range or single row", () => {
    const range = buildCitation({
      chunkId: "chunk-csv",
      documentName: "roster.csv",
      page: null,
      row: 2,
      text: "[CSV, rows 2-21]\nName | Role",
    });
    expect(range).toEqual({
      chunkId: "chunk-csv",
      documentName: "roster.csv",
      page: null,
      row: 2,
      label: "rows 2 to 21",
    });

    const single = buildCitation({
      chunkId: "chunk-csv-2",
      documentName: "roster.csv",
      page: null,
      row: 5,
      text: "Name | Role",
    });
    expect(single.label).toBe("row 5");
  });

  it("omits label when no location field is available and includes number when supplied", () => {
    const bare = buildCitation({
      chunkId: "chunk-bare",
      documentName: "notes.txt",
      page: null,
      text: "Plain text.",
    });
    expect(bare).toEqual({
      chunkId: "chunk-bare",
      documentName: "notes.txt",
      page: null,
    });

    const numbered = buildCitation(
      {
        chunkId: "chunk-pdf",
        documentName: "Club handbook.pdf",
        page: 3,
        text: "Fees.",
      },
      2,
    );
    expect(numbered).toEqual({
      number: 2,
      chunkId: "chunk-pdf",
      documentName: "Club handbook.pdf",
      page: 3,
      label: "page 3",
    });
  });

  it("extractCitationNumbers ignores markers inside inline code spans, fenced blocks, and indented code blocks", () => {
    const text = [
      "Use `values[1]` and ``arr[2]`` here [3].",
      "```ts",
      "const x = list[4];",
      "```",
      "",
      "    total = cells[6]",
      "",
      "See [5].",
    ].join("\n");
    expect(extractCitationNumbers(text)).toEqual([3, 5]);
  });

  it("stripMarkdownCodeBlocks removes fenced and indented code blocks while keeping inline code", () => {
    const text = [
      "Use `values[1]` in the sheet [3].",
      "```python",
      "x = arr[4]",
      "```",
      "",
      "    total = cells[6]",
      "",
      "See [5].",
    ].join("\n");
    expect(stripMarkdownCodeBlocks(text)).toBe(
      "Use `values[1]` in the sheet [3].\n\n\n\n\n\n\nSee [5].",
    );
  });

  it("aligns inline code boundaries inside GFM tables with remarkGfm", () => {
    const table = [
      "| Formula | Note |",
      "| --- | --- |",
      "| `a[5] | 200k |",
      "| `b[4] \\| c` | Real [1] |",
    ].join("\n");
    expect(extractCitationNumbers(table)).toEqual([5, 1]);
  });
});
