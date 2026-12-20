import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createAdminClient } from "@/server/config/supabase";
import { ACCESS_LEVELS, DOCUMENTS_BUCKET } from "../constants/documents.constants";
import type {
  AccessLevel,
  DocumentRemovalRepository,
  DocumentToRemove,
} from "../interfaces/documents.interface";

function isAccessLevel(value: string): value is AccessLevel {
  return (ACCESS_LEVELS as readonly string[]).includes(value);
}

// Repository: documents has no delete policy for users and the bucket has none at all, so this uses
// the admin client. It is reached only from an Admin's request (withRole(["admin"])).
export class SupabaseDocumentRemovalRepository implements DocumentRemovalRepository {
  constructor(private readonly client: () => SupabaseClient<Database> = createAdminClient) {}

  async find(documentId: string): Promise<DocumentToRemove | null> {
    const { data, error } = await this.client()
      .from("documents")
      .select("id, name, access_level, storage_path")
      .eq("id", documentId)
      .maybeSingle();
    if (error) throw new Error(`document read failed: ${error.message}`);
    if (!data || !isAccessLevel(data.access_level)) return null;
    return {
      id: data.id,
      name: data.name,
      accessLevel: data.access_level,
      storagePath: data.storage_path,
    };
  }

  async deleteRow(documentId: string): Promise<boolean> {
    const { data, error } = await this.client()
      .from("documents")
      .delete()
      .eq("id", documentId)
      .select("id");
    if (error) throw new Error(`document delete failed: ${error.message}`);
    return (data ?? []).length > 0;
  }

  async removeObject(storagePath: string): Promise<void> {
    const { error } = await this.client().storage.from(DOCUMENTS_BUCKET).remove([storagePath]);
    if (error) throw new Error(`storage delete failed: ${error.message}`);
  }
}
