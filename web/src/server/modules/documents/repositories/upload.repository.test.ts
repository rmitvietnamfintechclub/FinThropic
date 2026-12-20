import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/server/config/database.types";
import { SupersededNotFoundError } from "../errors";
import type { NewBatchRows } from "../interfaces/documents.interface";
import { SupabaseUploadRepository } from "./upload.repository";

// A fake Supabase client that records each call and answers what the test says.
function fakeClient(answers: { documentsError?: { code: string; message: string } } = {}) {
  const calls: { table: string; op: string; value?: unknown }[] = [];
  const client = {
    storage: {
      from: (bucket: string) => ({
        createSignedUploadUrl: async (path: string) => {
          calls.push({ table: `storage:${bucket}`, op: "sign", value: path });
          return { data: { signedUrl: `https://storage.test/${path}?token=t` }, error: null };
        },
      }),
    },
    from: (table: string) => ({
      insert: (value: unknown) => {
        calls.push({ table, op: "insert", value });
        if (table === "upload_batches") {
          return {
            select: () => ({ single: async () => ({ data: { id: "batch-1" }, error: null }) }),
          };
        }
        return Promise.resolve({ error: answers.documentsError ?? null });
      },
      delete: () => ({
        eq: async (column: string, value: string) => {
          calls.push({ table, op: "delete", value: `${column}=${value}` });
          return { error: null };
        },
      }),
    }),
  } as unknown as SupabaseClient<Database>;
  return { client, calls };
}

const rows: NewBatchRows = {
  adminId: "admin-1",
  accessLevel: "ebmb",
  academicYear: null,
  effectiveDate: "2026-12-01",
  documents: [
    {
      id: "doc-1",
      name: "Quy chế.pdf",
      fileType: "pdf",
      storagePath: "doc-1/Quy che.pdf",
      supersedesId: null,
    },
  ],
};

describe("SupabaseUploadRepository", () => {
  it("signs an upload in the private documents bucket", async () => {
    const { client, calls } = fakeClient();
    const url = await new SupabaseUploadRepository(() => client).signUpload("doc-1/a.pdf");
    expect(url).toBe("https://storage.test/doc-1/a.pdf?token=t");
    expect(calls).toEqual([{ table: "storage:documents", op: "sign", value: "doc-1/a.pdf" }]);
  });

  it("writes the batch, then every document as uploading in that batch", async () => {
    const { client, calls } = fakeClient();
    const batchId = await new SupabaseUploadRepository(() => client).createBatch(rows);
    expect(batchId).toBe("batch-1");
    expect(calls).toEqual([
      { table: "upload_batches", op: "insert", value: { uploaded_by: "admin-1" } },
      {
        table: "documents",
        op: "insert",
        value: [
          {
            id: "doc-1",
            name: "Quy chế.pdf",
            file_type: "pdf",
            storage_path: "doc-1/Quy che.pdf",
            access_level: "ebmb",
            owner: "admin-1",
            status: "uploading",
            batch_id: "batch-1",
            academic_year: null,
            effective_date: "2026-12-01",
            supersedes_id: null,
          },
        ],
      },
    ]);
  });

  it("removes the empty batch and says so when the older version does not exist", async () => {
    const { client, calls } = fakeClient({
      documentsError: { code: "23503", message: "violates foreign key constraint" },
    });
    await expect(
      new SupabaseUploadRepository(() => client).createBatch(rows),
    ).rejects.toBeInstanceOf(SupersededNotFoundError);
    expect(calls.at(-1)).toEqual({ table: "upload_batches", op: "delete", value: "id=batch-1" });
  });

  it("removes the empty batch and fails on any other error", async () => {
    const { client, calls } = fakeClient({ documentsError: { code: "XX000", message: "boom" } });
    await expect(new SupabaseUploadRepository(() => client).createBatch(rows)).rejects.toThrow(
      "documents insert failed: boom",
    );
    expect(calls.at(-1)).toEqual({ table: "upload_batches", op: "delete", value: "id=batch-1" });
  });
});
