import "server-only";
import type { BatchRequestDto } from "@/contracts/documents.dto";
import { fileTypeOf } from "@/contracts/documents.dto";
import type { AuditService } from "@/server/modules/audit";
import type {
  CreatedBatch,
  PlannedDocument,
  UploadRepository,
  UploadService,
} from "../interfaces/documents.interface";
import { storagePath } from "../models/storage.model";

// Service: the rules of a batch upload (PBI-021, #128). The file never passes through our server: the
// browser PUTs it to a signed Storage URL (Vercel's body limit is 4.5 MB, files are up to 20 MB).
export class DefaultUploadService implements UploadService {
  constructor(
    private readonly repository: UploadRepository,
    private readonly audit: AuditService,
    private readonly newId: () => string = () => crypto.randomUUID(),
  ) {}

  async createBatch(adminId: string, input: BatchRequestDto): Promise<CreatedBatch> {
    // The first copy is kept (#130). A file that names the version it replaces is never a copy. This
    // is by name and size; the worker compares the content once the file is there.
    const copies = await Promise.all(
      input.files.map((file) =>
        file.supersedesId
          ? null
          : this.repository.findSameFile(file.name, file.size, input.accessLevel),
      ),
    );
    const planned: (PlannedDocument | null)[] = input.files.map((file, index) => {
      if (copies[index]) return null;
      const id = this.newId();
      const fileType = fileTypeOf(file.name);
      // The validator already refused any other ending; this keeps the type honest.
      if (!fileType) throw new Error("a file type passed validation without a known ending");
      return {
        id,
        name: file.name,
        fileType,
        storagePath: storagePath(id, file.name),
        supersedesId: file.supersedesId ?? null,
      };
    });
    const documents = planned.filter((document) => document !== null);

    // Sign first: if Storage refuses, nothing is written. Signing needs no row and no object.
    const uploadUrls = await Promise.all(
      planned.map((document) => document && this.repository.signUpload(document.storagePath)),
    );

    const batchId = await this.repository.createBatch({
      adminId,
      accessLevel: input.accessLevel,
      academicYear: input.academicYear ?? null,
      effectiveDate: input.effectiveDate ?? null,
      documents,
    });

    // One event for the batch, naming every file (AC3 of PBI-022: actor, action, target, time).
    const names = documents.map((document) => document.name);
    if (names.length > 0) {
      await this.audit.record({
        actorId: adminId,
        action: "document.upload",
        target: names.length === 1 ? (names[0] ?? "1 file") : `${names.length} files`,
        metadata: { files: names, accessLevel: input.accessLevel },
      });
    }

    return {
      batchId,
      files: input.files.map((file, index) => ({
        name: file.name,
        documentId: planned[index]?.id ?? null,
        uploadUrl: uploadUrls[index] ?? null,
        duplicateOf: copies[index] ?? null,
      })),
    };
  }
}
