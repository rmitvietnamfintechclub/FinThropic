import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createAdminClient } from "@/server/config/supabase";
import type {
  AccessLevel,
  DocumentLevelRepository,
  ListedDocument,
} from "../interfaces/documents.interface";
import { DOCUMENT_COLUMNS, type DocumentRow, toListedDocument } from "./documentList.repository";

// Repository: documents has no update policy for users, so this uses the admin client. It is reached
// only from an Admin's request (withRole(["admin"])).
export class SupabaseDocumentLevelRepository implements DocumentLevelRepository {
  constructor(private readonly client: () => SupabaseClient<Database> = createAdminClient) {}

  async find(documentId: string): Promise<ListedDocument | null> {
    const { data, error } = await this.client()
      .from("documents")
      .select(DOCUMENT_COLUMNS)
      .eq("id", documentId)
      .maybeSingle()
      .overrideTypes<DocumentRow, { merge: false }>();
    if (error) throw new Error(`document read failed: ${error.message}`);
    return data ? toListedDocument(data) : null;
  }

  async changeLevel(documentId: string, level: AccessLevel): Promise<ListedDocument | null> {
    const { data, error } = await this.client()
      .from("documents")
      .update({ access_level: level })
      .eq("id", documentId)
      .neq("access_level", level)
      .select(DOCUMENT_COLUMNS)
      .maybeSingle()
      .overrideTypes<DocumentRow, { merge: false }>();
    if (error) throw new Error(`document level change failed: ${error.message}`);
    return data ? toListedDocument(data) : null;
  }
}
