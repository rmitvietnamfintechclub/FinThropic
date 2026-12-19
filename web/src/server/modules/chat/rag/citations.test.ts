import { describe, expect, it } from "vitest";
import {
  buildCitation,
  buildCitationSectionKey,
  extractCitationNumbers,
  stripMarkdownCodeBlocks,
} from "./citations";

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

describe("buildCitationSectionKey (#457)", () => {
  it("keys PDF chunks by document identity plus page", () => {
    const page3 = buildCitationSectionKey({
      chunkId: "pdf-1",
      documentId: "doc-handbook",
      documentName: "Handbook.pdf",
      page: 3,
    });
    const page3OtherPiece = buildCitationSectionKey({
      chunkId: "pdf-2",
      documentId: "doc-handbook",
      documentName: "Renamed handbook.pdf",
      page: 3,
    });
    const page4 = buildCitationSectionKey({
      chunkId: "pdf-3",
      documentId: "doc-handbook",
      documentName: "Handbook.pdf",
      page: 4,
    });
    const otherDocument = buildCitationSectionKey({
      chunkId: "pdf-4",
      documentId: "doc-other",
      documentName: "Handbook.pdf",
      page: 3,
    });

    expect(page3).toBe(page3OtherPiece);
    expect(page3).not.toBe(page4);
    expect(page3).not.toBe(otherDocument);
  });

  it("normalizes DOCX headings and separates different headings", () => {
    const heading = buildCitationSectionKey({
      chunkId: "docx-1",
      documentId: "doc-policy",
      documentName: "Policy.docx",
      page: null,
      section: " 3.2   Budget ",
    });
    const normalizedSame = buildCitationSectionKey({
      chunkId: "docx-2",
      documentId: "doc-policy",
      documentName: "Policy.docx",
      page: null,
      section: "3.2 BUDGET",
    });
    const otherHeading = buildCitationSectionKey({
      chunkId: "docx-3",
      documentId: "doc-policy",
      documentName: "Policy.docx",
      page: null,
      section: "3.3 Budget",
    });

    expect(heading).toBe(normalizedSame);
    expect(heading).not.toBe(otherHeading);
  });

  it("keys XLSX and CSV chunks by normalized sheet, row, and resolved rowEnd", () => {
    const block = buildCitationSectionKey({
      chunkId: "xlsx-1",
      documentId: "doc-budget",
      documentName: "Budget.xlsx",
      page: null,
      sheet: "Events",
      row: 2,
      rowEnd: 21,
    });
    const sameBlockFromHeader = buildCitationSectionKey({
      chunkId: "xlsx-2",
      documentId: "doc-budget",
      documentName: "Budget.xlsx",
      page: null,
      sheet: " events ",
      row: 2,
      text: "[Events, rows 2-21]\nMore columns",
    });
    const nextBlock = buildCitationSectionKey({
      chunkId: "xlsx-3",
      documentId: "doc-budget",
      documentName: "Budget.xlsx",
      page: null,
      sheet: "Events",
      row: 22,
      rowEnd: 41,
    });
    const csvBlock = buildCitationSectionKey({
      chunkId: "csv-1",
      documentId: "doc-roster",
      documentName: "roster.csv",
      page: null,
      row: 2,
      text: "[CSV, rows 2-21]\nName | Role",
    });
    const csvSameBlock = buildCitationSectionKey({
      chunkId: "csv-2",
      documentId: "doc-roster",
      documentName: "roster.csv",
      page: null,
      row: 2,
      rowEnd: 21,
    });

    expect(block).toBe(sameBlockFromHeader);
    expect(block).not.toBe(nextBlock);
    expect(csvBlock).toBe(csvSameBlock);
  });

  it("shares one null-place key per DOCX document when all location fields are null", () => {
    const first = buildCitationSectionKey({
      chunkId: "docx-1",
      documentId: "doc-policy",
      documentName: "Policy.docx",
      page: null,
    });
    const second = buildCitationSectionKey({
      chunkId: "docx-2",
      documentId: "doc-policy",
      documentName: "Policy.docx",
      page: null,
      section: null,
      sheet: null,
      row: null,
    });
    const otherDocument = buildCitationSectionKey({
      chunkId: "docx-3",
      documentId: "doc-other",
      documentName: "Policy.docx",
      page: null,
    });

    expect(first).toBe(second);
    expect(first).not.toBe(otherDocument);
  });

  it("keeps headingless null-location chunks separate from a real 'Start of document' heading", () => {
    const headingless = buildCitationSectionKey({
      chunkId: "docx-intro",
      documentId: "doc-policy",
      documentName: "Policy.docx",
      page: null,
    });
    const realHeading = buildCitationSectionKey({
      chunkId: "docx-heading",
      documentId: "doc-policy",
      documentName: "Policy.docx",
      page: null,
      section: "Start of document",
    });

    expect(headingless).not.toBe(realHeading);
  });

  it("normalizes single-row rowEnd equal to row or missing to the same key", () => {
    const xlsxExplicitEnd = buildCitationSectionKey({
      chunkId: "xlsx-1",
      documentId: "doc-budget",
      documentName: "Budget.xlsx",
      page: null,
      sheet: "Events",
      row: 5,
      rowEnd: 5,
    });
    const xlsxMissingEnd = buildCitationSectionKey({
      chunkId: "xlsx-2",
      documentId: "doc-budget",
      documentName: "Budget.xlsx",
      page: null,
      sheet: "Events",
      row: 5,
    });
    const csvExplicitEnd = buildCitationSectionKey({
      chunkId: "csv-1",
      documentId: "doc-roster",
      documentName: "roster.csv",
      page: null,
      row: 5,
      rowEnd: 5,
    });
    const csvMissingEnd = buildCitationSectionKey({
      chunkId: "csv-2",
      documentId: "doc-roster",
      documentName: "roster.csv",
      page: null,
      row: 5,
      rowEnd: null,
    });

    expect(xlsxExplicitEnd).toBe(xlsxMissingEnd);
    expect(csvExplicitEnd).toBe(csvMissingEnd);
  });
});
