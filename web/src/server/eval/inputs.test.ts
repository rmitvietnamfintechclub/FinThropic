import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  InputError,
  checkEvalInputs,
  evalChunkRowSchema,
  evalQuestionRowSchema,
  extractRowRange,
  holdsAnswer,
  matchesGold,
  parseJsonl,
} from "./inputs";

const sampleChunks = [
  { chunkId: "pdf-1", documentName: "handbook.pdf", page: 2, text: "Fee is 50,000 VND." },
  {
    chunkId: "docx-1",
    documentName: "policy.docx",
    section: "Governance > Voting Rules",
    text: "Paid members vote in March.",
  },
  {
    chunkId: "xlsx-1",
    documentName: "budget.xlsx",
    sheet: "Events",
    row: 2,
    text: "[Events, rows 2-5]\nItem | Amount\nWorkshop | 2000000",
  },
  {
    chunkId: "csv-1",
    documentName: "events.csv",
    row: 4,
    rowEnd: 8,
    text: "[CSV, rows 4-8]\nDate | Event\n2026-10-01 | Orientation",
  },
];

describe("eval inputs", () => {
  it("counts another passage as gold only when it holds a whole evidence group", () => {
    const gold = { documentName: "handbook.pdf", page: 2 };
    const other = {
      documentName: "rules.docx",
      section: "Fees",
      text: "Phí là 50,000 VND mỗi kỳ.",
    };
    expect(holdsAnswer(other, { gold })).toBe(false);
    expect(holdsAnswer(other, { gold, evidence: [["phi", "50,000 VND"]] })).toBe(true);
    expect(holdsAnswer(other, { gold, evidence: [["50,000 VND", "per year"]] })).toBe(false);
    expect(holdsAnswer(other, { gold, evidence: [["0,000 VND"]] })).toBe(false);
    expect(holdsAnswer(other, { gold: null, evidence: [["50,000 VND"]] })).toBe(false);
  });

  it("parses PDF, DOCX, XLSX, and CSV chunk shapes in one schema", () => {
    const jsonl = sampleChunks.map((row) => JSON.stringify(row)).join("\n");
    const parsed = parseJsonl(jsonl, evalChunkRowSchema, "chunks.jsonl");
    expect(parsed).toHaveLength(4);
  });

  it("uses the whole document as gold when it has no pages, headings or rows", () => {
    const [letter] = parseJsonl(
      JSON.stringify({ chunkId: "c0", documentName: "letter.docx", text: "Join one project." }),
      evalChunkRowSchema,
      "chunks.jsonl",
    );
    expect(matchesGold(letter, { documentName: "letter.docx" })).toBe(true);
    expect(matchesGold(letter, { documentName: "other.docx" })).toBe(false);
    expect(matchesGold(sampleChunks[0], { documentName: "handbook.pdf" })).toBe(false);
  });

  it("rejects sheet without row and multi-location gold objects", () => {
    const badSheetOnly = JSON.stringify({
      id: "q1",
      question: "q",
      gold: { documentName: "budget.xlsx", sheet: "Events" },
    });
    const badBoth = JSON.stringify({
      id: "q2",
      question: "q",
      gold: { documentName: "handbook.pdf", page: 1, section: "Intro" },
    });
    expect(() => parseJsonl(badSheetOnly, evalQuestionRowSchema, "q.jsonl")).toThrow(
      "sheet requires row",
    );
    expect(() => parseJsonl(badBoth, evalQuestionRowSchema, "q.jsonl")).toThrow(
      "at most one location",
    );
  });

  it("matches gold across PDF page, DOCX section (whitespace/case insensitive), and sheet row ranges", () => {
    expect(matchesGold(sampleChunks[0], { documentName: "handbook.pdf", page: 2 })).toBe(true);
    expect(matchesGold(sampleChunks[0], { documentName: "handbook.pdf", page: 3 })).toBe(false);

    expect(
      matchesGold(sampleChunks[1], {
        documentName: "policy.docx",
        section: "  governance >   voting rules ",
      }),
    ).toBe(true);

    expect(extractRowRange(sampleChunks[2])).toEqual({ start: 2, end: 5 });
    expect(
      matchesGold(sampleChunks[2], { documentName: "budget.xlsx", sheet: "Events", row: 4 }),
    ).toBe(true);
    expect(
      matchesGold(sampleChunks[2], { documentName: "budget.xlsx", sheet: "Other", row: 4 }),
    ).toBe(false);
    expect(
      matchesGold(sampleChunks[2], { documentName: "budget.xlsx", sheet: "Events", row: 6 }),
    ).toBe(false);

    expect(matchesGold(sampleChunks[3], { documentName: "events.csv", row: 7 })).toBe(true);
  });

  it("accepts null gold for no-answer questions and fails loudly when gold points to no chunk", () => {
    const validQuestions = parseJsonl(
      [
        JSON.stringify({
          id: "q-pdf",
          question: "What is the fee?",
          language: "en",
          expectedAnswer: "50,000 VND per semester.",
          gold: { documentName: "handbook.pdf", page: 2 },
        }),
        JSON.stringify({
          id: "q-none",
          question: "Who won in 2018?",
          gold: null,
        }),
      ].join("\n"),
      evalQuestionRowSchema,
      "questions.jsonl",
    );
    expect(() => checkEvalInputs(sampleChunks, validQuestions)).not.toThrow();

    const orphanQuestions = parseJsonl(
      JSON.stringify({
        id: "q-miss",
        question: "Missing sheet row?",
        gold: { documentName: "budget.xlsx", sheet: "Events", row: 99 },
      }),
      evalQuestionRowSchema,
      "questions.jsonl",
    );
    expect(() => checkEvalInputs(sampleChunks, orphanQuestions)).toThrow(
      "gold budget.xlsx Events row 99 matches no chunk",
    );
  });

  it("refuses a pair that is not one English and one Vietnamese row with the same gold", () => {
    const row = (
      id: string,
      language: "en" | "vi",
      gold: { documentName: string; page: number },
    ) => ({
      id,
      question: "Fee?",
      language,
      pairId: "fee",
      gold,
    });
    const fee = { documentName: "handbook.pdf", page: 2 };
    expect(() =>
      checkEvalInputs(sampleChunks, [row("a", "en", fee), row("b", "vi", fee)]),
    ).not.toThrow();
    expect(() => checkEvalInputs(sampleChunks, [row("a", "en", fee)])).toThrow(
      'pair "fee" needs exactly one en and one vi row',
    );
    expect(() =>
      checkEvalInputs(sampleChunks, [row("a", "en", fee), { ...row("b", "vi", fee), gold: null }]),
    ).toThrow('pair "fee" has two different golds');
  });

  it("parses optional follow-up history turns and rejects invalid history turns", () => {
    const withHistory = parseJsonl(
      JSON.stringify({
        id: "f-01",
        question: "Does that include alumni?",
        history: [
          { role: "user", text: "What is the club membership fee?" },
          { role: "assistant", text: "It is 50,000 VND per semester [1]." },
        ],
        gold: { documentName: "handbook.pdf", page: 2 },
      }),
      evalQuestionRowSchema,
      "followups.jsonl",
    );
    expect(withHistory[0]?.history).toEqual([
      { role: "user", text: "What is the club membership fee?" },
      { role: "assistant", text: "It is 50,000 VND per semester [1]." },
    ]);

    const badRole = JSON.stringify({
      id: "f-02",
      question: "And the deadline?",
      history: [{ role: "system", text: "Prior context" }],
      gold: null,
    });
    expect(() => parseJsonl(badRole, evalQuestionRowSchema, "followups.jsonl")).toThrow(InputError);

    const blankTurn = JSON.stringify({
      id: "f-03",
      question: "And the deadline?",
      history: [{ role: "user", text: "   " }],
      gold: null,
    });
    expect(() => parseJsonl(blankTurn, evalQuestionRowSchema, "followups.jsonl")).toThrow(
      InputError,
    );
  });

  it("validates example followups.jsonl against public-chunks.jsonl with short follow-up phrases", () => {
    const exampleDir = resolve(import.meta.dirname, "example");
    const chunks = parseJsonl(
      readFileSync(resolve(exampleDir, "public-chunks.jsonl"), "utf8"),
      evalChunkRowSchema,
      "public-chunks.jsonl",
    );
    const followups = parseJsonl(
      readFileSync(resolve(exampleDir, "followups.jsonl"), "utf8"),
      evalQuestionRowSchema,
      "followups.jsonl",
    );

    expect(() => checkEvalInputs(chunks, followups)).not.toThrow();
    expect(followups.map((row) => row.question)).toEqual(
      expect.arrayContaining(["là sao", "giải thích thêm", "còn gì nữa", "and the deadline?"]),
    );
    expect(followups.some((row) => (row.history?.length ?? 0) >= 4)).toBe(true);
  });
});
