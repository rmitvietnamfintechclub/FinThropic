import "server-only";
import type { AuditService } from "@/server/modules/audit";
import type {
  AccessLevel,
  DocumentLevelRepository,
  DocumentLevelService,
  ListedDocument,
} from "../interfaces/documents.interface";

// Service: change who may read a document (PBI-022 AC2, #133).
//
// The level lives only on the documents row. Chunks hold no copy: Row Level Security reads the level
// of their document on every query (0005_read_by_level.sql), so search, answers and citations follow
// from the next request on, with nothing to re-index and no file to move.
export class DefaultDocumentLevelService implements DocumentLevelService {
  constructor(
    private readonly repository: DocumentLevelRepository,
    private readonly audit: AuditService,
  ) {}

  async reclassify(
    adminId: string,
    documentId: string,
    level: AccessLevel,
  ): Promise<ListedDocument | null> {
    const changed = await this.repository.changeLevel(documentId, level);
    // Already at that level (a repeated click, or another Admin was first): not an event to log.
    if (!changed) return this.repository.find(documentId);

    await this.audit.record({
      actorId: adminId,
      action: "document.reclassify",
      target: changed.name,
      metadata: { accessLevel: level },
    });
    return changed;
  }
}
