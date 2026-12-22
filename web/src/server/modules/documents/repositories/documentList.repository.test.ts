import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { documentQueryDtoSchema } from "@/contracts/documents.dto";
import type { Database } from "@/server/config/database.types";
import { SupabaseDocumentListRepository } from "./documentList.repository";

type Answer = {
  data: unknown;
  count?: number | null;
  error: { message: string; code?: string } | null;
};

// A fake client: every query method records its call; awaiting the chain gives the next answer.
function fakeClient(...answers: Answer[]) {
  const calls: unknown[][] = [];
  const builder: Record<string, unknown> = {
    then: (resolve: (answer: Answer) => unknown) =>
      Promise.resolve(answers.shift() ?? { data: [], count: 0, error: null }).then(resolve),
  };
  for (const method of ["from", "select", "eq", "ilike", "order", "range", "overrideTypes"]) {
    builder[method] = (...args: unknown[]) => {
      calls.push([method, ...args]);
      return builder;
    };
  }
  return { client: () => builder as unknown as SupabaseClient<Database>, calls };
}

const row = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Handbook.pdf",
  file_type: "pdf",
  access_level: "member",
  status: "failed",
  error: "no chunk produced",
  created_at: "2026-12-01T03:04:05.123456+00:00",
  academic_year: "2026",
  effective_date: null,
  is_current: true,
  owner: { name: "Admin" },
  supersedes: null,
};

const query = (change = {}) => documentQueryDtoSchema.parse(change);

describe("SupabaseDocumentListRepository.list", () => {
  it("reads one page of the current versions, newest first, and maps each row", async () => {
    const { client, calls } = fakeClient({ data: [row], count: 21, error: null });
    await expect(
      new SupabaseDocumentListRepository(client).list(query({ page: 2 })),
    ).resolves.toEqual({
      items: [
        {
          id: row.id,
          name: "Handbook.pdf",
          fileType: "pdf",
          accessLevel: "member",
          status: "failed",
          owner: "Admin",
          error: "no chunk produced",
          createdAt: row.created_at,
          academicYear: "2026",
          effectiveDate: null,
          isCurrent: true,
          supersedes: null,
        },
      ],
      total: 21,
    });
    expect(calls).toContainEqual(["eq", "is_current", true]);
    expect(calls).toContainEqual(["range", 20, 39]);
    expect(calls.filter(([method]) => method === "ilike")).toEqual([]);
  });

  it("passes each filter that is set, and takes %, _ and \\ in the search as plain characters", async () => {
    const { client, calls } = fakeClient();
    await new SupabaseDocumentListRepository(client).list(
      query({ search: " 50%_a\\b ", status: "failed", accessLevel: "ebmb", versions: "all" }),
    );
    expect(calls).toContainEqual(["ilike", "name", "%50\\%\\_a\\\\b%"]);
    expect(calls.filter(([method]) => method === "eq")).toEqual([
      ["eq", "status", "failed"],
      ["eq", "access_level", "ebmb"],
    ]);
  });

  it("answers a page past the end with no documents and the real total", async () => {
    const { client } = fakeClient(
      { data: null, error: { message: "range", code: "PGRST103" } },
      { data: null, count: 3, error: null },
    );
    await expect(
      new SupabaseDocumentListRepository(client).list(query({ page: 9 })),
    ).resolves.toEqual({ items: [], total: 3 });
  });

  it("fails when the database cannot answer", async () => {
    const { client } = fakeClient({ data: null, error: { message: "down" } });
    await expect(new SupabaseDocumentListRepository(client).list(query())).rejects.toThrow("down");
  });
});
