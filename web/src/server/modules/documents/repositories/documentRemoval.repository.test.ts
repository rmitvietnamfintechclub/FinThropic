import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/server/config/database.types";
import { SupabaseDocumentRemovalRepository } from "./documentRemoval.repository";

const DOC = "11111111-1111-4111-8111-111111111111";

// A fake client: each chain records its calls and ends with the answer the test gives it.
function fakeClient(answers: {
  find?: { data: unknown; error: { message: string } | null };
  deleted?: { data: unknown; error: { message: string } | null };
  storage?: { error: { message: string } | null };
}) {
  const calls: unknown[][] = [];
  const chain = (end: () => unknown) => {
    const builder: Record<string, unknown> = {};
    for (const method of ["select", "eq", "delete"]) {
      builder[method] = (...args: unknown[]) => {
        calls.push([method, ...args]);
        if (method === "select" && args[0] === "id") return Promise.resolve(end());
        return builder;
      };
    }
    builder.maybeSingle = async () => {
      calls.push(["maybeSingle"]);
      return end();
    };
    return builder;
  };
  const client = {
    from: (table: string) => {
      calls.push(["from", table]);
      return {
        select: (columns: string) => {
          calls.push(["select", columns]);
          return chain(() => answers.find);
        },
        delete: () => {
          calls.push(["delete"]);
          return chain(() => answers.deleted);
        },
      };
    },
    storage: {
      from: (bucket: string) => ({
        remove: async (paths: string[]) => {
          calls.push(["storage.remove", bucket, paths]);
          return answers.storage ?? { error: null };
        },
      }),
    },
  } as unknown as SupabaseClient<Database>;
  return { client, calls };
}

describe("SupabaseDocumentRemovalRepository", () => {
  it("reads the name, level and path of the document", async () => {
    const { client, calls } = fakeClient({
      find: {
        data: { id: DOC, name: "a.pdf", access_level: "ebmb", storage_path: `${DOC}/a.pdf` },
        error: null,
      },
    });
    await expect(new SupabaseDocumentRemovalRepository(() => client).find(DOC)).resolves.toEqual({
      id: DOC,
      name: "a.pdf",
      accessLevel: "ebmb",
      storagePath: `${DOC}/a.pdf`,
    });
    expect(calls).toEqual([
      ["from", "documents"],
      ["select", "id, name, access_level, storage_path"],
      ["eq", "id", DOC],
      ["maybeSingle"],
    ]);
  });

  it("answers null for a missing document", async () => {
    const { client } = fakeClient({ find: { data: null, error: null } });
    await expect(new SupabaseDocumentRemovalRepository(() => client).find(DOC)).resolves.toBeNull();
  });

  it("deletes the row by id and says whether it was there", async () => {
    const { client, calls } = fakeClient({ deleted: { data: [{ id: DOC }], error: null } });
    await expect(new SupabaseDocumentRemovalRepository(() => client).deleteRow(DOC)).resolves.toBe(
      true,
    );
    expect(calls).toEqual([["from", "documents"], ["delete"], ["eq", "id", DOC], ["select", "id"]]);

    const gone = fakeClient({ deleted: { data: [], error: null } });
    await expect(
      new SupabaseDocumentRemovalRepository(() => gone.client).deleteRow(DOC),
    ).resolves.toBe(false);
  });

  it("removes the object from the private documents bucket", async () => {
    const { client, calls } = fakeClient({});
    await new SupabaseDocumentRemovalRepository(() => client).removeObject(`${DOC}/a.pdf`);
    expect(calls).toEqual([["storage.remove", "documents", [`${DOC}/a.pdf`]]]);
  });

  it("fails loudly on a database or Storage error", async () => {
    const failing = fakeClient({
      find: { data: null, error: { message: "timeout" } },
      deleted: { data: null, error: { message: "locked" } },
      storage: { error: { message: "denied" } },
    });
    const repository = new SupabaseDocumentRemovalRepository(() => failing.client);
    await expect(repository.find(DOC)).rejects.toThrow("document read failed: timeout");
    await expect(repository.deleteRow(DOC)).rejects.toThrow("document delete failed: locked");
    await expect(repository.removeObject("x")).rejects.toThrow("storage delete failed: denied");
  });
});
