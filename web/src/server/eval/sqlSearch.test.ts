import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { EvalChunkRow } from "./inputs";
import { createSqlEvalSearchRepository, type EvalSearchRepository } from "./sqlSearch";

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
    text: "Quỹ đầu tư và dự án của câu lạc bộ do ban điều hành quản lý.",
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

describe("sqlEvalSearchRepository (Postgres 0006_search_keyword)", () => {
  let repo: EvalSearchRepository;

  beforeAll(async () => {
    repo = await createSqlEvalSearchRepository(chunks, vectors);
  }, 20_000);

  afterAll(async () => {
    await repo?.close();
    // Closing twice must be idempotent.
    await repo?.close();
  });

  it("ranks vector matches by exact cosine descending and preserves nullable page", async () => {
    const matches = await repo.searchVector([0, 0.9, 0.1], 2);
    expect(matches.map((m) => [m.chunkId, m.page])).toEqual([
      ["c-fee", 2],
      ["c-noise", null],
    ]);
  });

  it("runs production SQL ts_rank_cd to prioritize hyphenated acronyms over stray digit hits", async () => {
    const matches = await repo.searchKeyword("What does KPI-7 mean?", 5);
    expect(matches[0]?.chunkId).toBe("c-kpi");
    expect(matches[0]?.page).toBe(1);
    expect(matches[0]?.keywordRank).toBeGreaterThan(0);
  });

  it("matches Vietnamese queries typed without diacritics via immutable_unaccent", async () => {
    const matches = await repo.searchKeyword("kinh phi hoi vien", 5);
    expect(matches[0]?.chunkId).toBe("c-fee");
  });

  it("drops stop words before removing diacritics so đầu tư and dự án keep their terms and non-PDF page stays null", async () => {
    const invMatches = await repo.searchKeyword("đầu tư", 5);
    expect(invMatches).toHaveLength(1);
    expect(invMatches[0]?.chunkId).toBe("c-inv");
    expect(invMatches[0]?.page).toBeNull();
    expect(invMatches[0]?.section).toBe("Quỹ đầu tư");

    const projMatches = await repo.searchKeyword("dự án", 5);
    expect(projMatches[0]?.chunkId).toBe("c-inv");
    expect(projMatches[0]?.page).toBeNull();
    expect(projMatches[0]?.section).toBe("Quỹ đầu tư");

    const sheetMatches = await repo.searchKeyword("Quarter", 5);
    expect(sheetMatches[0]).toMatchObject({
      chunkId: "c-noise",
      page: null,
      sheet: "2026",
      row: 7,
    });
  });

  it("drops Vietnamese function words that strip to English stop words (0012, #301)", async () => {
    // Without 0012, "thể" becomes "the" and "ít" becomes "it", which match English chunks.
    const english = [{ ...chunks[0], text: "The KPI tracks it for the club." }];
    const local = await createSqlEvalSearchRepository(english, [vectors[0]]);
    try {
      expect(await local.searchKeyword("có thể", 5)).toEqual([]);
      expect(await local.searchKeyword("ít", 5)).toEqual([]);
    } finally {
      await local.close();
    }
    // Boots its own database, which passes the default 5 seconds on a busy machine.
  }, 30_000);

  it("returns no keyword hits for blank or stop-word-only queries", async () => {
    expect(await repo.searchKeyword("là của và những được không", 5)).toEqual([]);
    expect(await repo.searchKeyword("   ", 5)).toEqual([]);
  });

  it("rejects mismatched chunk and vector counts before booting PGlite", async () => {
    await expect(createSqlEvalSearchRepository(chunks, vectors.slice(0, 1))).rejects.toThrow(
      "does not match vector count",
    );
  });

  it("rejects a chunk carrying a control byte, naming the document and chunk", async () => {
    const dirty: EvalChunkRow[] = [
      { chunkId: "c-nul", documentName: "legacy.pdf", page: 1, text: "alpha\u0000beta" },
    ];
    await expect(createSqlEvalSearchRepository(dirty, [[0.1, 0.2]])).rejects.toThrow(
      "legacy.pdf chunk c-nul carries a control byte in text",
    );
  });
});

it("uses one canonical copy and its best score in both benchmark lists", async () => {
  const source = chunks[1];
  const duplicate = {
    ...source,
    chunkId: "duplicate",
    documentName: "copy.docx",
    text: source.text.normalize("NFD"),
  };
  const local = await createSqlEvalSearchRepository(
    [source, duplicate, chunks[0]],
    [
      [1, 0],
      [0, 1],
      [-1, 0],
    ],
  );
  try {
    for (const rank of ["cd0", "cd1", "cd5", "rank0", "rank1"] as const) {
      await local.useRanking(rank);
      const lexical = await local.searchKeyword("kinh phi", 10);
      expect(lexical).toHaveLength(1);
      for (const query of [
        [1, 0],
        [0, 1],
      ]) {
        const matches = await local.searchVector(query, 2);
        expect(matches.map((m) => m.chunkId)).toEqual([lexical[0].chunkId, "c-kpi"]);
        expect(matches[0].score).toBe(1);
      }
    }
  } finally {
    await local.close();
  }
}, 20000);
