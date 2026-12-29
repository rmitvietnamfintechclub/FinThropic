import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import type { Database } from "@/server/config/database.types";
import * as supabaseConfig from "@/server/config/supabase";
import { createSearchRepository, SupabaseSearchRepository } from "./search.repository";

// A fake client that records the call and answers with what the test gives it.
function fakeClient(answer: { data: unknown; error: { message: string } | null }) {
  const calls: { fn: string; args: unknown }[] = [];
  const client = {
    rpc: async (fn: string, args: unknown) => {
      calls.push({ fn, args });
      return answer;
    },
  } as unknown as SupabaseClient<Database>;
  return { client, calls };
}

describe("SupabaseSearchRepository.searchVector", () => {
  it("sends the vector as pgvector text and the limit", async () => {
    const { client, calls } = fakeClient({ data: [], error: null });
    await new SupabaseSearchRepository(client).searchVector([0.5, -0.25], 5);
    expect(calls).toEqual([
      { fn: "search_chunks_vector", args: { query_embedding: "[0.5,-0.25]", match_count: 5 } },
    ]);
  });

  it("maps database columns to ChunkMatch, similarity as score", async () => {
    const { client } = fakeClient({
      data: [
        {
          chunk_id: "c1",
          document_id: "d1",
          document_name: "Club handbook",
          chunk_text: "Budget requests go to the Treasurer.",
          page: 4,
          similarity: 0.82,
        },
      ],
      error: null,
    });
    expect(await new SupabaseSearchRepository(client).searchVector([1], 5)).toEqual([
      {
        chunkId: "c1",
        documentId: "d1",
        documentName: "Club handbook",
        text: "Budget requests go to the Treasurer.",
        page: 4,
        score: 0.82,
      },
    ]);
  });

  it("returns an empty list when nothing matches", async () => {
    const { client } = fakeClient({ data: null, error: null });
    expect(await new SupabaseSearchRepository(client).searchVector([1], 5)).toEqual([]);
  });

  it("throws when the database refuses, instead of answering with nothing", async () => {
    const { client } = fakeClient({ data: null, error: { message: "permission denied" } });
    await expect(new SupabaseSearchRepository(client).searchVector([1], 5)).rejects.toThrow(
      "search_chunks_vector failed: permission denied",
    );
  });
});

describe("versions (#135)", () => {
  it("asks for older versions in every search only when told to, and passes the version on", async () => {
    const row = {
      chunk_id: "c1",
      document_id: "d1",
      document_name: "Guideline",
      chunk_text: "Two weeks.",
      page: 1,
      similarity: 0.8,
      version: "2025-10-01",
    };
    const { client, calls } = fakeClient({ data: [row], error: null });
    const older = new SupabaseSearchRepository(client, { includeOld: true });
    expect((await older.searchVector([1], 5))[0]?.version).toBe("2025-10-01");
    await older.searchKeyword("rule", 5);
    await older.searchBm25("rule", "", 5);
    expect(calls).toHaveLength(3);
    for (const call of calls) expect(call.args).toMatchObject({ include_old: true });

    const current = fakeClient({ data: [], error: null });
    await new SupabaseSearchRepository(current.client).searchBm25("rule", "", 5);
    expect(current.calls[0]?.args).not.toHaveProperty("include_old");
  });
});

describe("SupabaseSearchRepository.searchKeyword", () => {
  it("sends the query text and the limit", async () => {
    const { client, calls } = fakeClient({ data: [], error: null });
    await new SupabaseSearchRepository(client).searchKeyword("KPI-7", 20);
    expect(calls).toEqual([
      { fn: "search_chunks_keyword", args: { query: "KPI-7", match_count: 20 } },
    ]);
  });

  it("maps database columns to KeywordChunkMatch, keyword_rank as keywordRank (including null page)", async () => {
    const { client } = fakeClient({
      data: [
        {
          chunk_id: "c2",
          document_id: "d1",
          document_name: "Club handbook",
          chunk_text: "KPI-7 counts active members.",
          page: 2,
          keyword_rank: 0.42,
        },
        {
          chunk_id: "c3",
          document_id: "d2",
          document_name: "Policy.docx",
          chunk_text: "Board elections.",
          page: null,
          section: "3.2 Governance",
          sheet: null,
          row: null,
          keyword_rank: 0.31,
        },
        {
          chunk_id: "c4",
          document_id: "d3",
          document_name: "Budget.xlsx",
          chunk_text: "[Events, rows 4-9]\nName | Cost",
          page: null,
          section: null,
          sheet: "Events",
          row: 4,
          keyword_rank: 0.25,
        },
      ],
      error: null,
    });
    expect(await new SupabaseSearchRepository(client).searchKeyword("KPI-7", 20)).toEqual([
      {
        chunkId: "c2",
        documentId: "d1",
        documentName: "Club handbook",
        text: "KPI-7 counts active members.",
        page: 2,
        keywordRank: 0.42,
      },
      {
        chunkId: "c3",
        documentId: "d2",
        documentName: "Policy.docx",
        text: "Board elections.",
        page: null,
        section: "3.2 Governance",
        keywordRank: 0.31,
      },
      {
        chunkId: "c4",
        documentId: "d3",
        documentName: "Budget.xlsx",
        text: "[Events, rows 4-9]\nName | Cost",
        page: null,
        sheet: "Events",
        row: 4,
        keywordRank: 0.25,
      },
    ]);
  });

  it("returns an empty list when nothing matches", async () => {
    const { client } = fakeClient({ data: null, error: null });
    expect(await new SupabaseSearchRepository(client).searchKeyword("KPI-7", 20)).toEqual([]);
  });

  it("throws when the database refuses, instead of answering with nothing", async () => {
    const { client } = fakeClient({ data: null, error: { message: "permission denied" } });
    await expect(new SupabaseSearchRepository(client).searchKeyword("KPI-7", 20)).rejects.toThrow(
      "search_chunks_keyword failed: permission denied",
    );
  });
});

describe("createSearchRepository", () => {
  it.each(["", "   "])("fails closed when the caller access token is blank (%j)", (token) => {
    const userClientSpy = vi.spyOn(supabaseConfig, "createUserClient");
    expect(() => createSearchRepository(token)).toThrow("access token");
    expect(userClientSpy).not.toHaveBeenCalled();
    userClientSpy.mockRestore();
  });

  it("builds a search repository backed by createUserClient(token), never createAdminClient", async () => {
    const { client, calls } = fakeClient({ data: [], error: null });
    const userClientSpy = vi.spyOn(supabaseConfig, "createUserClient").mockReturnValue(client);
    const adminClientSpy = vi.spyOn(supabaseConfig, "createAdminClient");
    try {
      const repo = createSearchRepository("member-jwt");
      await repo.searchKeyword("handbook", 5);
      expect(userClientSpy).toHaveBeenCalledWith("member-jwt");
      expect(adminClientSpy).not.toHaveBeenCalled();
      expect(calls).toEqual([
        { fn: "search_chunks_keyword", args: { query: "handbook", match_count: 5 } },
      ]);
    } finally {
      userClientSpy.mockRestore();
      adminClientSpy.mockRestore();
    }
  });
});

it("keeps the two BM25 rankings separate and preserves social citation fields", async () => {
  const row = {
    chunk_id: "a",
    document_id: "doc",
    document_name: "Posts.docx",
    chunk_text: "post",
    page: null,
    section: "2026-03-01",
    keyword_rank: 1,
  };
  const { client, calls } = fakeClient({
    data: [
      { ...row, arm: "en" },
      { ...row, chunk_id: "b", arm: "original" },
    ],
    error: null,
  });
  const results = await new SupabaseSearchRepository(client).searchBm25("budget", "ngân sách", 20);
  expect(calls).toEqual([
    {
      fn: "search_chunks_bm25",
      args: { english_query: "budget", original_query: "ngân sách", match_count: 20 },
    },
  ]);
  expect(results.english).toMatchObject([{ chunkId: "a", section: "2026-03-01" }]);
  expect(results.original).toMatchObject([{ chunkId: "b", section: "2026-03-01" }]);
});
