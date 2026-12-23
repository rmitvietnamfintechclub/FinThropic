import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { documentStatusDtoSchema } from "@/contracts/documents.dto";
import type { Database } from "@/server/config/database.types";
import { createAdminClient } from "@/server/config/supabase";
import { DOCUMENTS_BUCKET } from "../constants/documents.constants";
import type {
  BatchFile,
  DocumentStatus,
  IndexingRepository,
} from "../interfaces/documents.interface";

const COLUMNS = "id, status, error, storage_path";

const toFile = (row: {
  id: string;
  status: string;
  error: string | null;
  storage_path: string;
}): BatchFile => ({
  documentId: row.id,
  status: documentStatusDtoSchema.parse(row.status),
  error: row.error,
  storagePath: row.storage_path,
});

// Repository: people cannot read or change a document that is not ready, and the bucket has no policy
// at all, so this uses the admin client. It is reached only from an Admin's request.
export class SupabaseIndexingRepository implements IndexingRepository {
  constructor(private readonly client: () => SupabaseClient<Database> = createAdminClient) {}

  async batchFiles(batchId: string): Promise<BatchFile[] | null> {
    const { data, error } = await this.client()
      .from("upload_batches")
      .select(`documents(${COLUMNS})`)
      .eq("id", batchId)
      .maybeSingle();
    if (error) throw new Error(`batch read failed: ${error.message}`);
    return data ? data.documents.map(toFile) : null;
  }

  async findFile(documentId: string): Promise<BatchFile | null> {
    const { data, error } = await this.client()
      .from("documents")
      .select(COLUMNS)
      .eq("id", documentId)
      .maybeSingle();
    if (error) throw new Error(`document read failed: ${error.message}`);
    return data ? toFile(data) : null;
  }

  async hasArrived(storagePath: string): Promise<boolean> {
    const { data } = await this.client().storage.from(DOCUMENTS_BUCKET).exists(storagePath);
    return data;
  }

  async queue(documentIds: string[], from: DocumentStatus): Promise<number> {
    // The status filter makes two clicks at once safe: only one of them finds the row to change.
    const { data, error } = await this.client()
      .from("documents")
      .update({ status: "processing", error: null, processing_started_at: null })
      .in("id", documentIds)
      .eq("status", from)
      .select("id");
    if (error) throw new Error(`document queue failed: ${error.message}`);
    return data.length;
  }
}
