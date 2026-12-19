import { describe, expect, it } from "vitest";
import {
  FALLBACK_REPLY,
  MERGED_CONTEXT_LIMIT,
  RELEVANCE_THRESHOLD,
  RRF_K,
} from "../../constants/chat.constants";
import { runPipeline } from "../pipeline";
import type { KeywordMatch, RagChunk, RagContext, RagStep } from "../types";
import { mergeRrf, mergeRrfStep } from "./mergeRrf.step";
import { thresholdStep } from "./threshold.step";

function vectorChunk(id: string, score: number, page = 1): RagChunk {
  return {
    chunkId: id,
    documentName: "handbook.pdf",
    text: `Chunk ${id}`,
    page,
    score,
  };
}

function keywordChunk(id: string, keywordRank: number, page = 1): KeywordMatch {
  return {
    chunkId: id,
    documentName: "handbook.pdf",
    text: `Chunk ${id}`,
    page,
    keywordRank,
  };
}

function context(overrides: Partial<RagContext> = {}): RagContext {
  return { question: "q", history: [], chunks: [], citations: [], timings: {}, ...overrides };
}

describe("mergeRrf", () => {
  it("TC2 (AC2): scores chunks by 1/(60 + rank) across both lists and preserves cosine similarity", () => {
    const vectorMatches = [vectorChunk("c1", 0.85, 1), vectorChunk("c2", 0.72, 2)];
    const keywordMatches = [
      keywordChunk("c3", 0.9, 3),
      keywordChunk("c4", 0.5, 4),
      keywordChunk("c1", 0.2, 1),
    ];

    const merged = mergeRrf(vectorMatches, keywordMatches);

    expect(RRF_K).toBe(60);
    expect(merged.map((entry) => entry.chunk.chunkId)).toEqual(["c1", "c3", "c2", "c4"]);

    expect(merged[0].rrfScore).toBeCloseTo(1 / 61 + 1 / 63, 12);
    expect(merged[0].chunk.score).toBe(0.85);

    expect(merged[1].rrfScore).toBeCloseTo(1 / 61, 12);
    // Keyword-only matches never receive an RRF score or keywordRank as their relevance score.
    expect(merged[1].chunk.score).toBe(0);

    expect(merged[2].rrfScore).toBeCloseTo(1 / 62, 12);
    expect(merged[2].chunk.score).toBe(0.72);

    expect(merged[3].rrfScore).toBeCloseTo(1 / 62, 12);
    expect(merged[3].chunk.score).toBe(0);
  });

  it("breaks equal RRF ties by higher cosine similarity, then chunkId ascending", () => {
    const vectorMatches = [vectorChunk("c-b", 0.91), vectorChunk("c-a", 0.65)];
    const keywordMatches = [keywordChunk("c-a", 1.0), keywordChunk("c-b", 0.8)];

    const byCosine = mergeRrf(vectorMatches, keywordMatches);
    // Both have RRF score 1/61 + 1/62; higher cosine wins.
    expect(byCosine.map((entry) => entry.chunk.chunkId)).toEqual(["c-b", "c-a"]);

    const equalCosine = mergeRrf(
      [vectorChunk("c-b", 0.7), vectorChunk("c-a", 0.7)],
      [keywordChunk("c-a", 1.0), keywordChunk("c-b", 0.8)],
    );
    // Both have equal RRF and equal cosine; chunkId ascending wins.
    expect(equalCosine.map((entry) => entry.chunk.chunkId)).toEqual(["c-a", "c-b"]);
  });

  it("counts duplicate chunkIds within the same list only once at their best rank", () => {
    const merged = mergeRrf(
      [vectorChunk("c1", 0.8), vectorChunk("c1", 0.6), vectorChunk("c2", 0.75)],
      [keywordChunk("c2", 0.5), keywordChunk("c2", 0.4)],
    );

    const byId = Object.fromEntries(merged.map((entry) => [entry.chunk.chunkId, entry.rrfScore]));
    expect(byId.c1).toBeCloseTo(1 / 61, 12);
    expect(byId.c2).toBeCloseTo(1 / 63 + 1 / 61, 12);
  });

  it("caps returned chunks at the requested limit (including zero)", () => {
    const vectorMatches = Array.from({ length: 8 }, (_, i) =>
      vectorChunk(`v${i + 1}`, 0.9 - i * 0.05),
    );
    expect(mergeRrf(vectorMatches, [], 3)).toHaveLength(3);
    expect(mergeRrf(vectorMatches, [], 0)).toEqual([]);
    expect(mergeRrf(vectorMatches, [], -2)).toEqual([]);
  });
});

describe("mergeRrfStep", () => {
  it("caps merged context at MERGED_CONTEXT_LIMIT chunks", async () => {
    const vectorMatches = Array.from({ length: 10 }, (_, i) =>
      vectorChunk(`c${String(i + 1).padStart(2, "0")}`, 0.95 - i * 0.02),
    );
    const keywordMatches = [keywordChunk("c08", 0.9), keywordChunk("c09", 0.8)];

    const result = await mergeRrfStep.run(context({ vectorMatches, keywordMatches }));

    expect(result.chunks).toHaveLength(MERGED_CONTEXT_LIMIT);
    expect(result.chunks.map((chunk) => chunk.chunkId)).toEqual([
      "c08",
      "c09",
      "c01",
      "c02",
      "c03",
      "c04",
    ]);
  });

  it("returns empty chunks when both lists are empty, and passes through when unset", async () => {
    const empty = await mergeRrfStep.run(context({ vectorMatches: [], keywordMatches: [] }));
    expect(empty.chunks).toEqual([]);

    const preExisting = [vectorChunk("legacy", 0.88)];
    const untouched = await mergeRrfStep.run(context({ chunks: preExisting }));
    expect(untouched.chunks).toEqual(preExisting);
  });

  it("preserves cosine scores so thresholdStep refuses keyword-only or low-similarity runs", async () => {
    const keywordOnlySearch: RagStep = {
      name: "search",
      async run(ctx) {
        return {
          ...ctx,
          vectorMatches: [vectorChunk("low", RELEVANCE_THRESHOLD - 0.1)],
          keywordMatches: [keywordChunk("kw-only", 2.5)],
        };
      },
    };

    const refused = await runPipeline({ question: "off topic", history: [] }, [
      keywordOnlySearch,
      mergeRrfStep,
      thresholdStep,
    ]);

    expect(refused.outcome).toBe("not_available");
    expect(refused.answer).toBe(FALLBACK_REPLY);

    const relevantSearch: RagStep = {
      name: "search",
      async run(ctx) {
        return {
          ...ctx,
          vectorMatches: [
            vectorChunk("low-both", 0.1),
            vectorChunk("relevant", RELEVANCE_THRESHOLD),
          ],
          keywordMatches: [keywordChunk("low-both", 3.0)],
        };
      },
    };

    const accepted = await runPipeline({ question: "club fee", history: [] }, [
      relevantSearch,
      mergeRrfStep,
      thresholdStep,
    ]);

    expect(accepted.outcome).toBeUndefined();
    expect(accepted.chunks.map((c) => c.chunkId)).toEqual(["low-both", "relevant"]);
  });

  it("keeps the best vector-only chunk in ctx.chunks and passes threshold when six shared chunks outrank it", async () => {
    const fakeSearch: RagStep = {
      name: "search",
      async run(ctx) {
        return {
          ...ctx,
          vectorMatches: [
            vectorChunk("best", 0.9, 1),
            ...Array.from({ length: 7 }, (_, i) => vectorChunk(`weak${i}`, 0.3, i + 2)),
          ],
          keywordMatches: Array.from({ length: 6 }, (_, i) =>
            keywordChunk(`weak${i}`, 1 - i * 0.1),
          ),
        };
      },
    };

    const result = await runPipeline({ question: "specific rule", history: [] }, [
      fakeSearch,
      mergeRrfStep,
      thresholdStep,
    ]);

    expect(result.outcome).toBeUndefined();
    expect(result.answer).toBeUndefined();
    expect(result.chunks).toHaveLength(MERGED_CONTEXT_LIMIT);
    expect(result.chunks).toContainEqual(expect.objectContaining({ chunkId: "best", score: 0.9 }));
  });

  it("preserves section, sheet, row, and rowEnd through RRF fusion for DOCX/XLSX citations (#87)", () => {
    const merged = mergeRrf(
      [
        {
          chunkId: "docx-1",
          documentName: "Policy.docx",
          text: "Board rules.",
          page: null,
          section: "3.2 Governance",
          score: 0.85,
        },
      ],
      [
        {
          chunkId: "xlsx-1",
          documentName: "Budget.xlsx",
          text: "[Events, rows 4-9]\nEvent | Cost",
          page: null,
          sheet: "Events",
          row: 4,
          rowEnd: 9,
          keywordRank: 0.7,
        },
      ],
    );

    expect(merged.map((entry) => entry.chunk)).toEqual([
      expect.objectContaining({
        chunkId: "docx-1",
        page: null,
        section: "3.2 Governance",
      }),
      expect.objectContaining({
        chunkId: "xlsx-1",
        page: null,
        sheet: "Events",
        row: 4,
        rowEnd: 9,
      }),
    ]);
  });

  it("preserves documentId through RRF fusion for section identity (#457)", () => {
    const merged = mergeRrf(
      [
        {
          chunkId: "docx-1",
          documentId: "doc-policy",
          documentName: "Policy.docx",
          text: "Board rules.",
          page: null,
          section: "3.2 Governance",
          score: 0.85,
        },
      ],
      [
        {
          chunkId: "xlsx-1",
          documentId: "doc-budget",
          documentName: "Budget.xlsx",
          text: "[Events, rows 4-9]\nEvent | Cost",
          page: null,
          sheet: "Events",
          row: 4,
          rowEnd: 9,
          keywordRank: 0.7,
        },
      ],
    );

    expect(merged.map((entry) => [entry.chunk.chunkId, entry.chunk.documentId])).toEqual([
      ["docx-1", "doc-policy"],
      ["xlsx-1", "doc-budget"],
    ]);
  });
});
