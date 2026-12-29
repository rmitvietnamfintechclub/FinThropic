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
//
// The order is refusals, audit event, change, as for an account's role (accounts.service.ts): if the
// log cannot be written, nothing changes, so no level ever changes without an event.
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
    const document = await this.repository.find(documentId);
    if (!document) return null;
    // Nothing to change, nothing to log.
    if (document.accessLevel === level) return document;

    await this.audit.record({
      actorId: adminId,
      action: "document.reclassify",
      target: document.name,
      metadata: { from: document.accessLevel, to: level },
    });
    // Null: another Admin deleted it between the two calls.
    return this.repository.changeLevel(documentId, level);
  }
}
