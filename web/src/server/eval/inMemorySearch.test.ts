import { describe, expect, it } from "vitest";
import { createInMemorySearchRepository } from "./inMemorySearch";
import type { EvalChunkRow } from "./inputs";

const chunks: EvalChunkRow[] = [
  {
    chunkId: "c-kpi",
    documentName: "handbook.pdf",
    page: 1,
    text: "KPI-7 tracks new members joining each semester.",
  },
  {
    chunkId: "c-fee",
    documentName: "handbook.pdf",
    page: 2,
    text: "Kinh phí hội viên là 200.000 đồng mỗi học kỳ.",
  },
  {
    chunkId: "c-inv",
    documentName: "policy.docx",
    section: "Quỹ đầu tư",
    text: "Quỹ đầu tư của câu lạc bộ do ban điều hành quản lý.",
  },
  {
    chunkId: "c-noise",
    documentName: "budget.xlsx",
    sheet: "2026",
    row: 7,
    text: "[2026, rows 7-7]\nQuarter | Value\nQ1 | 7",
  },
];

const vectors = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [0.2, 0.2, 0.2],
];

describe("inMemorySearchRepository", () => {
  it("ranks vector matches by exact cosine descending", async () => {
    const repo = createInMemorySearchRepository(chunks, vectors);
    const matches = await repo.searchVector([0, 0.9, 0.1], 2);
    expect(matches.map((m) => m.chunkId)).toEqual(["c-fee", "c-noise"]);
  });

  it("finds hyphenated acronyms and prioritizes full acronym match over stray digit hits", async () => {
    const repo = createInMemorySearchRepository(chunks, vectors);
    const matches = await repo.searchKeyword("What does KPI-7 mean?", 5);
    expect(matches[0]?.chunkId).toBe("c-kpi");
  });

  it("matches Vietnamese queries typed without diacritics", async () => {
    const repo = createInMemorySearchRepository(chunks, vectors);
    const matches = await repo.searchKeyword("kinh phi hoi vien", 5);
    expect(matches[0]?.chunkId).toBe("c-fee");
  });

  it("drops stop words before removing diacritics so đầu tư preserves tư", async () => {
    const repo = createInMemorySearchRepository(chunks, vectors);
    const matches = await repo.searchKeyword("đầu tư", 5);
    expect(matches.some((m) => m.chunkId === "c-inv")).toBe(true);
  });

  it("returns no keyword hits for blank or stop-word-only queries", async () => {
    const repo = createInMemorySearchRepository(chunks, vectors);
    expect(await repo.searchKeyword("là của và những được không", 5)).toEqual([]);
    expect(await repo.searchKeyword("   ", 5)).toEqual([]);
  });
});
