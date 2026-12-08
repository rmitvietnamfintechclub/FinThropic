import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/server/config/database.types";
import { SupabaseCitationRepository } from "./citation.repository";

type Answer = { data: unknown; error: { message: string } | null };

// A fake client factory: every query method records its call and returns the same builder,
// and maybeSingle ends the chain with the answer the test gives it.
function fakeFactory(answer: Answer) {
  const tokens: string[] = [];
  const calls: { method: string; args: unknown[] }[] = [];
  const factory = (accessToken: string) => {
    tokens.push(accessToken);
    const builder = {
      from: (...args: unknown[]) => record("from", args),
      select: (...args: unknown[]) => record("select", args),
      eq: (...args: unknown[]) => record("eq", args),
      maybeSingle: async () => {
        calls.push({ method: "maybeSingle", args: [] });
        return answer;
      },
    };
    function record(method: string, args: unknown[]) {
      calls.push({ method, args });
      return builder;
    }
    return builder as unknown as SupabaseClient<Database>;
  };
  return { factory, tokens, calls };
}

const CHUNK_ID = "0b7c1a52-9a3e-4f43-8d0e-6f1d2c3b4a51";

const chunkRow = {
  text: "Budget requests go to the Treasurer.",
  page: 4,
  section: null,
  sheet: null,
  row: null,
  documents: { name: "Club handbook.pdf", file_type: "pdf" },
};

describe("SupabaseCitationRepository.findAccessibleChunk", () => {
  it("queries chunks joined with documents using the caller's own access token", async () => {
    const { factory, tokens, calls } = fakeFactory({ data: chunkRow, error: null });
    await new SupabaseCitationRepository(factory).findAccessibleChunk("member-jwt", CHUNK_ID);

    expect(tokens).toEqual(["member-jwt"]);
    expect(calls).toEqual([
      { method: "from", args: ["chunks"] },
      {
        method: "select",
        args: ["text, page, section, sheet, row, documents!inner(name, file_type)"],
      },
      { method: "eq", args: ["id", CHUNK_ID] },
      { method: "maybeSingle", args: [] },
    ]);
  });

  it("maps a chunk row with an object-shaped joined document to AccessibleChunk", async () => {
    const { factory } = fakeFactory({ data: chunkRow, error: null });
    await expect(
      new SupabaseCitationRepository(factory).findAccessibleChunk("member-jwt", CHUNK_ID),
    ).resolves.toEqual({
      documentName: "Club handbook.pdf",
      fileType: "pdf",
      text: "Budget requests go to the Treasurer.",
      page: 4,
      section: null,
      sheet: null,
      row: null,
    });
  });

  it("maps a chunk row when the joined document comes back as a single-element array", async () => {
    const { factory } = fakeFactory({
      data: {
        ...chunkRow,
        page: null,
        sheet: "Events",
        row: 7,
        documents: [{ name: "Budget 2026.xlsx", file_type: "xlsx" }],
      },
      error: null,
    });
    await expect(
      new SupabaseCitationRepository(factory).findAccessibleChunk("ebmb-jwt", CHUNK_ID),
    ).resolves.toEqual({
      documentName: "Budget 2026.xlsx",
      fileType: "xlsx",
      text: "Budget requests go to the Treasurer.",
      page: null,
      section: null,
      sheet: "Events",
      row: 7,
    });
  });

  it("returns null when RLS hides the chunk or the chunk does not exist", async () => {
    const { factory } = fakeFactory({ data: null, error: null });
    await expect(
      new SupabaseCitationRepository(factory).findAccessibleChunk("member-jwt", CHUNK_ID),
    ).resolves.toBeNull();
  });

  it("returns null when the joined document relation is empty", async () => {
    const { factory } = fakeFactory({ data: { ...chunkRow, documents: [] }, error: null });
    await expect(
      new SupabaseCitationRepository(factory).findAccessibleChunk("member-jwt", CHUNK_ID),
    ).resolves.toBeNull();
  });

  it("returns null when the joined document has an unknown file_type", async () => {
    const { factory } = fakeFactory({
      data: { ...chunkRow, documents: { name: "Deck.pptx", file_type: "pptx" } },
      error: null,
    });
    await expect(
      new SupabaseCitationRepository(factory).findAccessibleChunk("member-jwt", CHUNK_ID),
    ).resolves.toBeNull();
  });

  it.each(["", "   ", "\t\n"])(
    "fails closed without calling the database when the access token is blank (%j)",
    async (blankToken) => {
      const { factory, tokens, calls } = fakeFactory({ data: chunkRow, error: null });
      await expect(
        new SupabaseCitationRepository(factory).findAccessibleChunk(blankToken, CHUNK_ID),
      ).resolves.toBeNull();
      expect(tokens).toEqual([]);
      expect(calls).toEqual([]);
    },
  );

  it("throws when the database answers with an error instead of hiding it as unavailable", async () => {
    const { factory } = fakeFactory({ data: null, error: { message: "connection lost" } });
    await expect(
      new SupabaseCitationRepository(factory).findAccessibleChunk("member-jwt", CHUNK_ID),
    ).rejects.toThrow("citation chunk read failed: connection lost");
  });
});
