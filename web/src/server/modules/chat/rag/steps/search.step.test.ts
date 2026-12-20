import { describe, expect, it } from "vitest";
import type {
  AccessLevel,
  ChunkMatch,
  KeywordChunkMatch,
  SearchRepository,
} from "@/server/modules/documents";
import {
  FALLBACK_REPLY,
  KEYWORD_SEARCH_LIMIT,
  MERGED_CONTEXT_LIMIT,
  RELEVANCE_THRESHOLD,
  VECTOR_SEARCH_LIMIT,
} from "../../constants/chat.constants";
import { runPipeline } from "../pipeline";
import type { RagContext, RagStep } from "../types";
import { mergeRrfStep } from "./mergeRrf.step";
import { createSearchStep } from "./search.step";
import { thresholdStep } from "./threshold.step";

function context(overrides: Partial<RagContext> = {}): RagContext {
  return { question: "q", history: [], chunks: [], citations: [], timings: {}, ...overrides };
}

const vectorMatch: ChunkMatch = {
  chunkId: "c1",
  documentId: "d1",
  documentName: "Club handbook 2026.pdf",
  text: "Members meet every second Thursday.",
  page: 3,
  score: 0.82,
};

const keywordMatch: KeywordChunkMatch = {
  chunkId: "c2",
  documentId: "d2",
  documentName: "Operations guide.pdf",
  text: "KPI-7 counts active members per semester.",
  page: 5,
  keywordRank: 0.45,
};

function fakeRepository(
  vectorMatches: ChunkMatch[] = [],
  keywordMatches: KeywordChunkMatch[] = [],
) {
  const vectorCalls: { embedding: number[]; limit: number }[] = [];
  const keywordCalls: { query: string; limit: number }[] = [];
  const repository: SearchRepository = {
    async searchVector(embedding, limit) {
      vectorCalls.push({ embedding, limit });
      return vectorMatches.slice(0, limit);
    },
    async searchKeyword(query, limit) {
      keywordCalls.push({ query, limit });
      return keywordMatches.slice(0, limit);
    },
  };
  return { repository, vectorCalls, keywordCalls };
}

interface StoredChunk {
  accessLevel: AccessLevel;
  chunkId: string;
  documentId: string;
  documentName: string;
  text: string;
  page: number;
  similarity: number;
}

const STOP_WORDS = new Set(["what", "does", "mean", "the", "is", "of", "for", "and", "in"]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0 && !STOP_WORDS.has(token));
}

/**
 * Simulates SQL Row Level Security (`0005_read_by_level.sql` + `0006_search_keyword.sql`):
 * level comes from the caller's server session, never from the question or request.
 */
function fakeScopedRepository(level: AccessLevel, corpus: StoredChunk[]): SearchRepository {
  const readable = corpus.filter((row) => level === "ebmb" || row.accessLevel === "member");
  return {
    async searchVector(_embedding, limit) {
      return [...readable]
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, limit)
        .map(({ chunkId, documentId, documentName, text, page, similarity }) => ({
          chunkId,
          documentId,
          documentName,
          text,
          page,
          score: similarity,
        }));
    },
    async searchKeyword(query, limit) {
      const terms = tokenize(query);
      if (terms.length === 0) return [];
      return readable
        .map((row) => {
          const haystack = row.text.toLowerCase();
          const hits = terms.filter((term) => haystack.includes(term)).length;
          return { row, hits };
        })
        .filter(({ hits }) => hits > 0)
        .sort((a, b) => b.hits - a.hits || a.row.chunkId.localeCompare(b.row.chunkId))
        .slice(0, limit)
        .map(({ row, hits }) => ({
          chunkId: row.chunkId,
          documentId: row.documentId,
          documentName: row.documentName,
          text: row.text,
          page: row.page,
          keywordRank: hits,
        }));
    },
  };
}

describe("search step", () => {
  it("runs vector and keyword search with the widened limits and populates both lists", async () => {
    const { repository, vectorCalls, keywordCalls } = fakeRepository([vectorMatch], [keywordMatch]);
    const ctx = await createSearchStep(() => repository).run(
      context({ question: "What is KPI-7?", questionEmbedding: [0.6, 0.8] }),
    );

    expect(vectorCalls).toEqual([{ embedding: [0.6, 0.8], limit: VECTOR_SEARCH_LIMIT }]);
    expect(keywordCalls).toEqual([{ query: "What is KPI-7?", limit: KEYWORD_SEARCH_LIMIT }]);

    expect(ctx.vectorMatches).toEqual([
      {
        chunkId: "c1",
        documentId: "d1",
        documentName: "Club handbook 2026.pdf",
        text: "Members meet every second Thursday.",
        page: 3,
        score: 0.82,
      },
    ]);
    expect(ctx.keywordMatches).toEqual([
      {
        chunkId: "c2",
        documentId: "d2",
        documentName: "Operations guide.pdf",
        text: "KPI-7 counts active members per semester.",
        page: 5,
        keywordRank: 0.45,
      },
    ]);
    // Pre-fusion lists stay separate for mergeRrfStep instead of bypassing fusion via ctx.chunks.
    expect(ctx.chunks).toEqual([]);
  });

  it("uses the rewritten standalone question for keyword search when present", async () => {
    const { repository, keywordCalls } = fakeRepository([], [keywordMatch]);
    await createSearchStep(() => repository).run(
      context({
        question: "What does it measure?",
        rewritten: "What does KPI-7 measure?",
        questionEmbedding: [0.6, 0.8],
      }),
    );

    expect(keywordCalls).toEqual([
      { query: "What does KPI-7 measure?", limit: KEYWORD_SEARCH_LIMIT },
    ]);
  });

  it("executes both searches in parallel rather than waiting sequentially", async () => {
    const started: string[] = [];
    let releaseVector!: () => void;
    const vectorGate = new Promise<void>((resolve) => {
      releaseVector = resolve;
    });
    const repository: SearchRepository = {
      async searchVector() {
        started.push("vector");
        await vectorGate;
        return [vectorMatch];
      },
      async searchKeyword() {
        started.push("keyword");
        releaseVector();
        return [keywordMatch];
      },
    };

    const ctx = await createSearchStep(() => repository).run(
      context({ question: "KPI-7", questionEmbedding: [1, 0] }),
    );

    expect(started).toEqual(["vector", "keyword"]);
    expect(ctx.vectorMatches).toHaveLength(1);
    expect(ctx.keywordMatches).toHaveLength(1);
  });

  it("returns empty lists when nothing matches, so mergeRrf + threshold give the fallback", async () => {
    const { repository } = fakeRepository([], []);
    const ctx = await createSearchStep(() => repository).run(
      context({ questionEmbedding: [1, 0] }),
    );

    expect(ctx.vectorMatches).toEqual([]);
    expect(ctx.keywordMatches).toEqual([]);
  });

  it("builds the repository once per question across both parallel searches", async () => {
    let built = 0;
    const { repository } = fakeRepository([], []);
    const step = createSearchStep(() => {
      built += 1;
      return repository;
    });

    await step.run(context({ questionEmbedding: [1, 0] }));
    await step.run(context({ questionEmbedding: [1, 0] }));

    expect(built).toBe(2);
  });

  it("fails loudly when the question was not embedded without creating a repository", async () => {
    let built = 0;
    const { repository } = fakeRepository([vectorMatch], [keywordMatch]);
    await expect(
      createSearchStep(() => {
        built += 1;
        return repository;
      }).run(context()),
    ).rejects.toThrow("run embedQuestion first");
    expect(built).toBe(0);
  });

  it("propagates errors if either search fails instead of swallowing partial results", async () => {
    const failingKeywordRepo: SearchRepository = {
      async searchVector() {
        return [vectorMatch];
      },
      async searchKeyword() {
        throw new Error("search_chunks_keyword failed: connection lost");
      },
    };

    await expect(
      createSearchStep(() => failingKeywordRepo).run(context({ questionEmbedding: [1, 0] })),
    ).rejects.toThrow("search_chunks_keyword failed: connection lost");
  });
});

// These tests use a fake scoped repository to verify step-level access wiring; the real SQL Row
// Level Security guarantee is tested by the pgTAP suite (`supabase/tests/04_search_keyword.test.sql`
// and `05_read_by_level.test.sql`).
describe("AC3: access filter in both searches", () => {
  const ebmbOnlyCorpus: StoredChunk[] = [
    {
      accessLevel: "member",
      chunkId: "mem-general",
      documentId: "doc-member-1",
      documentName: "Member handbook.pdf",
      text: "Weekly club meetings happen every second Thursday.",
      page: 2,
      similarity: 0.21,
    },
    {
      accessLevel: "ebmb",
      chunkId: "ebmb-xq9",
      documentId: "doc-ebmb-1",
      documentName: "Board minutes.pdf",
      text: "Project XQ-9 reserve plan approved for next year.",
      page: 1,
      similarity: 0.94,
    },
  ];

  const overlappingTopicCorpus: StoredChunk[] = [
    {
      accessLevel: "member",
      chunkId: "mem-budget",
      documentId: "doc-member-2",
      documentName: "Member events guide.pdf",
      text: "Standard event budget allocation rules apply to club workshops.",
      page: 4,
      similarity: 0.72,
    },
    {
      accessLevel: "ebmb",
      chunkId: "ebmb-budget",
      documentId: "doc-ebmb-2",
      documentName: "Board budget minutes.pdf",
      text: "Executive board budget allocation and budget allocation reserve rules.",
      page: 3,
      similarity: 0.94,
    },
  ];

  const embedStub: RagStep = {
    name: "embedQuestion",
    async run(ctx) {
      return { ...ctx, questionEmbedding: [0.6, 0.8] };
    },
  };

  it("never returns an EBMB chunk to a Member in either list, even when the question names it", async () => {
    const memberCtx = await runPipeline({ question: "What does XQ-9 mean?", history: [] }, [
      embedStub,
      createSearchStep(() => fakeScopedRepository("member", ebmbOnlyCorpus)),
      mergeRrfStep,
      thresholdStep,
    ]);

    expect(memberCtx.vectorMatches?.some((c) => c.chunkId === "ebmb-xq9")).toBe(false);
    expect(memberCtx.keywordMatches?.some((c) => c.chunkId === "ebmb-xq9")).toBe(false);
    expect(memberCtx.chunks.some((c) => c.chunkId === "ebmb-xq9")).toBe(false);
    expect(memberCtx.keywordMatches).toEqual([]);
    expect(memberCtx.outcome).toBe("not_available");
    expect(memberCtx.answer).toBe(FALLBACK_REPLY);
    expect(memberCtx.vectorMatches?.[0]?.documentId).toBe("doc-member-1");
  });

  it("excludes EBMB chunks from both lists even when Member and EBMB chunks share a search term", async () => {
    const memberCtx = await runPipeline({ question: "budget allocation", history: [] }, [
      embedStub,
      createSearchStep(() => fakeScopedRepository("member", overlappingTopicCorpus)),
      mergeRrfStep,
      thresholdStep,
    ]);

    expect(memberCtx.vectorMatches?.map((c) => c.chunkId)).toEqual(["mem-budget"]);
    expect(memberCtx.keywordMatches?.map((c) => c.chunkId)).toEqual(["mem-budget"]);
    expect(memberCtx.chunks.map((c) => c.chunkId)).toEqual(["mem-budget"]);
    expect(memberCtx.outcome).toBeUndefined();
  });

  it("returns the EBMB chunk in both lists when the caller session level is EBMB", async () => {
    const ebmbCtx = await runPipeline({ question: "What does XQ-9 mean?", history: [] }, [
      embedStub,
      createSearchStep(() => fakeScopedRepository("ebmb", ebmbOnlyCorpus)),
      mergeRrfStep,
      thresholdStep,
    ]);

    expect(ebmbCtx.vectorMatches?.[0]?.chunkId).toBe("ebmb-xq9");
    expect(ebmbCtx.keywordMatches?.map((c) => c.chunkId)).toEqual(["ebmb-xq9"]);
    expect(ebmbCtx.keywordMatches?.[0]?.documentId).toBe("doc-ebmb-1");
    expect(ebmbCtx.chunks[0]).toMatchObject({
      chunkId: "ebmb-xq9",
      documentId: "doc-ebmb-1",
      score: 0.94,
    });
    expect(ebmbCtx.outcome).toBeUndefined();
  });
});

describe("search -> mergeRrf -> threshold pipeline integration", () => {
  it("pulls up to 20 per branch, fuses exact acronym hits to top, preserves cosine, and caps at 6", async () => {
    // 20 vector candidates where the exact acronym chunk sits outside top-8 (#15),
    // verifying the widened pool lets RRF lift it to rank #1 while preserving cosine similarity.
    const vectorPool: ChunkMatch[] = Array.from({ length: 20 }, (_, idx) => {
      const rank = idx + 1;
      return rank === 15
        ? {
            chunkId: "c-kpi7",
            documentId: "d-ops",
            documentName: "Operations guide.pdf",
            text: "KPI-7 tracks semester retention.",
            page: 7,
            score: RELEVANCE_THRESHOLD + 0.12,
          }
        : {
            chunkId: `c-vec-${rank}`,
            documentId: `d-vec-${rank}`,
            documentName: `Doc ${rank}.pdf`,
            text: `Semantic neighbor ${rank}`,
            page: rank,
            score: 0.78 - idx * 0.01,
          };
    });

    const keywordPool: KeywordChunkMatch[] = Array.from({ length: 20 }, (_, idx) => {
      const rank = idx + 1;
      return rank === 1
        ? {
            chunkId: "c-kpi7",
            documentId: "d-ops",
            documentName: "Operations guide.pdf",
            text: "KPI-7 tracks semester retention.",
            page: 7,
            keywordRank: 0.95,
          }
        : {
            chunkId: `c-kw-${rank}`,
            documentId: `d-kw-${rank}`,
            documentName: `Keyword Doc ${rank}.pdf`,
            text: `Lexical neighbor ${rank}`,
            page: rank,
            keywordRank: 0.8 - idx * 0.02,
          };
    });

    const { repository } = fakeRepository(vectorPool, keywordPool);
    const embedStub: RagStep = {
      name: "embedQuestion",
      async run(ctx) {
        return { ...ctx, questionEmbedding: [1, 0] };
      },
    };

    const ctx = await runPipeline({ question: "What is KPI-7?", history: [] }, [
      embedStub,
      createSearchStep(() => repository),
      mergeRrfStep,
      thresholdStep,
    ]);

    expect(ctx.vectorMatches).toHaveLength(20);
    expect(ctx.keywordMatches).toHaveLength(20);
    expect(ctx.chunks).toHaveLength(MERGED_CONTEXT_LIMIT);
    expect(ctx.chunks[0]).toEqual({
      chunkId: "c-kpi7",
      documentId: "d-ops",
      documentName: "Operations guide.pdf",
      text: "KPI-7 tracks semester retention.",
      page: 7,
      score: RELEVANCE_THRESHOLD + 0.12,
    });
    expect(ctx.outcome).toBeUndefined();
  });

  it("keeps a vector-only top match across 20 + 20 candidates when 6 shared weak chunks outrank it by RRF", async () => {
    const vectorPool: ChunkMatch[] = [
      {
        chunkId: "best",
        documentId: "d-best",
        documentName: "Membership rules.pdf",
        text: "Specific club policy answer.",
        page: 2,
        score: 0.9,
      },
      ...Array.from({ length: 19 }, (_, idx) => ({
        chunkId: `weak${idx + 1}`,
        documentId: `d-weak-${idx + 1}`,
        documentName: `Weak Doc ${idx + 1}.pdf`,
        text: `Low-relevance filler ${idx + 1}`,
        page: idx + 1,
        score: 0.3,
      })),
    ];

    const keywordPool: KeywordChunkMatch[] = Array.from({ length: 20 }, (_, idx) => {
      const rank = idx + 1;
      return rank <= 6
        ? {
            chunkId: `weak${rank}`,
            documentId: `d-weak-${rank}`,
            documentName: `Weak Doc ${rank}.pdf`,
            text: `Low-relevance filler ${rank}`,
            page: rank,
            keywordRank: 0.9 - idx * 0.05,
          }
        : {
            chunkId: `kw${rank}`,
            documentId: `d-kw-${rank}`,
            documentName: `Keyword Doc ${rank}.pdf`,
            text: `Lexical match ${rank}`,
            page: rank,
            keywordRank: 0.5 - idx * 0.01,
          };
    });

    const { repository } = fakeRepository(vectorPool, keywordPool);
    const embedStub: RagStep = {
      name: "embedQuestion",
      async run(ctx) {
        return { ...ctx, questionEmbedding: [1, 0] };
      },
    };

    const ctx = await runPipeline({ question: "club policy rule", history: [] }, [
      embedStub,
      createSearchStep(() => repository),
      mergeRrfStep,
      thresholdStep,
    ]);

    expect(ctx.vectorMatches).toHaveLength(20);
    expect(ctx.keywordMatches).toHaveLength(20);
    expect(ctx.chunks).toHaveLength(MERGED_CONTEXT_LIMIT);
    expect(ctx.chunks.some((c) => c.chunkId === "best" && c.score === 0.9)).toBe(true);
    expect(ctx.outcome).toBeUndefined();
  });
});
