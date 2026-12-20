import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createAdminClient } from "@/server/config/supabase";
import { SupersededNotFoundError } from "../errors";
import type { NewBatchRows, UploadRepository } from "../interfaces/documents.interface";

/** The private bucket of 20261210130229_documents_bucket.sql. */
export const DOCUMENTS_BUCKET = "documents";

/** Postgres: a foreign key refused the row (here documents.supersedes_id). */
const FOREIGN_KEY_VIOLATION = "23503";

// Repository: upload_batches and documents have no insert policy for users, and the bucket has no
// policy at all, so this uses the admin client. It is reached only from an Admin's request
// (withRole(["admin"])), and the owner it writes comes from that Admin's session (ADR 0005).
export class SupabaseUploadRepository implements UploadRepository {
  constructor(private readonly client: () => SupabaseClient<Database> = createAdminClient) {}

  async signUpload(storagePath: string): Promise<string> {
    const { data, error } = await this.client()
      .storage.from(DOCUMENTS_BUCKET)
      .createSignedUploadUrl(storagePath);
    if (error) throw new Error(`signing the upload failed: ${error.message}`);
    return data.signedUrl;
  }

  async createBatch(rows: NewBatchRows): Promise<string> {
    const db = this.client();
    const { data: batch, error: batchError } = await db
      .from("upload_batches")
      .insert({ uploaded_by: rows.adminId })
      .select("id")
      .single();
    if (batchError) throw new Error(`upload_batches insert failed: ${batchError.message}`);

    const { error } = await db.from("documents").insert(
      rows.documents.map((document) => ({
        id: document.id,
        name: document.name,
        file_type: document.fileType,
        storage_path: document.storagePath,
        access_level: rows.accessLevel,
        owner: rows.adminId,
        status: "uploading",
        batch_id: batch.id,
        academic_year: rows.academicYear,
        effective_date: rows.effectiveDate,
        supersedes_id: document.supersedesId,
      })),
    );
    if (error) {
      // One insert, so either every document row exists or none does. Remove the empty batch so the
      // Admin's retry starts clean; if that fails too, an empty batch row is harmless.
      await db.from("upload_batches").delete().eq("id", batch.id);
      if (error.code === FOREIGN_KEY_VIOLATION) throw new SupersededNotFoundError();
      throw new Error(`documents insert failed: ${error.message}`);
    }
    return batch.id;
  }
}
