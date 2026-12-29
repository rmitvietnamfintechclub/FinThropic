import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/server/config/database.types";
import { SupabaseDocumentLevelRepository } from "./documentLevel.repository";
import { DOCUMENT_COLUMNS } from "./documentList.repository";

type Answer = { data: unknown; error: { message: string } | null };

const DOC = "11111111-1111-4111-8111-111111111111";
const row = {
  id: DOC,
  name: "Handbook.pdf",
  file_type: "pdf",
  access_level: "ebmb",
  status: "ready",
  error: null,
  created_at: "2026-12-01T03:04:05.123456+00:00",
  academic_year: null,
  effective_date: null,
  is_current: true,
  owner: { name: "Admin" },
  supersedes: null,
};

// A fake client: every query method records its call; awaiting the chain gives the answer.
function fakeClient(answer: Answer) {
  const calls: unknown[][] = [];
  const builder: Record<string, unknown> = {
    then: (resolve: (value: Answer) => unknown) => Promise.resolve(answer).then(resolve),
  };
  for (const method of ["from", "select", "update", "eq", "neq", "maybeSingle", "overrideTypes"]) {
    builder[method] = (...args: unknown[]) => {
      calls.push([method, ...args]);
      return builder;
    };
  }
  const client = () => builder as unknown as SupabaseClient<Database>;
  return { repository: new SupabaseDocumentLevelRepository(client), calls };
}

describe("SupabaseDocumentLevelRepository", () => {
  it("sets only the level, only on that document, only where it is different", async () => {
    const { repository, calls } = fakeClient({ data: row, error: null });
    await expect(repository.changeLevel(DOC, "ebmb")).resolves.toMatchObject({
      id: DOC,
      accessLevel: "ebmb",
      owner: "Admin",
    });
    expect(calls).toEqual([
      ["from", "documents"],
      ["update", { access_level: "ebmb" }],
      ["eq", "id", DOC],
      ["neq", "access_level", "ebmb"],
      ["select", DOCUMENT_COLUMNS],
      ["maybeSingle"],
      ["overrideTypes"],
    ]);
  });

  it("answers null when nothing changed, and when there is no such document", async () => {
    const { repository } = fakeClient({ data: null, error: null });
    await expect(repository.changeLevel(DOC, "ebmb")).resolves.toBeNull();
    await expect(repository.find(DOC)).resolves.toBeNull();
  });

  it("reads one document by id", async () => {
    const { repository, calls } = fakeClient({ data: row, error: null });
    await expect(repository.find(DOC)).resolves.toMatchObject({ id: DOC, name: "Handbook.pdf" });
    expect(calls).toContainEqual(["eq", "id", DOC]);
  });

  it("fails when the database cannot answer", async () => {
    const { repository } = fakeClient({ data: null, error: { message: "down" } });
    await expect(repository.changeLevel(DOC, "ebmb")).rejects.toThrow("down");
    await expect(repository.find(DOC)).rejects.toThrow("down");
  });
});
