import "server-only";
import type { AuditService } from "@/server/modules/audit";
import { logger } from "@/server/utils/logger";
import { DRIVE_MARKER_PREFIX } from "../constants/documents.constants";
import type {
  DocumentRemovalRepository,
  DocumentRemovalService,
} from "../interfaces/documents.interface";

// Service: delete a document so it stops appearing at once (PBI-022 AC1, #132).
//
// The order is the point. The row goes first, and its chunks with it in the same statement
// (chunks.document_id is on delete cascade), so from that moment no search, answer or citation can
// reach the text. The file in Storage goes after: if that fails, a private object nobody can read is
// left behind and logged, which is harmless; the other order could leave a searchable document whose
// file is gone. The audit log row is kept (PBI-022 AC3).
export class DefaultDocumentRemovalService implements DocumentRemovalService {
  constructor(
    private readonly repository: DocumentRemovalRepository,
    private readonly audit: AuditService,
  ) {}

  async remove(adminId: string, documentId: string): Promise<boolean> {
    const document = await this.repository.find(documentId);
    if (!document) return false;

    // Another Admin may have deleted it between the two calls: then it is gone, not ours to log.
    if (!(await this.repository.deleteRow(document.id))) return false;

    // A document indexed straight from Drive has a marker, not a Storage object (ADR 0038).
    let file: "removed" | "none" | "left" = "none";
    if (!document.storagePath.startsWith(DRIVE_MARKER_PREFIX)) {
      try {
        await this.repository.removeObject(document.storagePath);
        file = "removed";
      } catch (error) {
        file = "left";
        logger.warn("document file not removed from storage", {
          documentId: document.id,
          reason: error instanceof Error ? error.message : "unknown",
        });
      }
    }

    await this.audit.record({
      actorId: adminId,
      action: "document.delete",
      target: document.name,
      metadata: { accessLevel: document.accessLevel, file },
    });
    return true;
  }
}
