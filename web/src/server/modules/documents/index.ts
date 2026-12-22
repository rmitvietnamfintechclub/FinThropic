import "server-only";
import { auditService } from "@/server/modules/audit";
import { createCitationController } from "./controllers/citation.controller";
import { createDocumentListController } from "./controllers/documentList.controller";
import { createDocumentRemovalController } from "./controllers/documentRemoval.controller";
import { createUploadController } from "./controllers/upload.controller";
import { SupabaseCitationRepository } from "./repositories/citation.repository";
import { SupabaseDocumentListRepository } from "./repositories/documentList.repository";
import { SupabaseDocumentRemovalRepository } from "./repositories/documentRemoval.repository";
import { SupabaseUploadRepository } from "./repositories/upload.repository";
import { DefaultCitationService } from "./services/citation.service";
import { DefaultDocumentListService } from "./services/documentList.service";
import { DefaultDocumentRemovalService } from "./services/documentRemoval.service";
import { DefaultUploadService } from "./services/upload.service";

// The only door into the documents module. Other modules import from here, never from inner folders.
export type * from "./interfaces/documents.interface";
export { CITATION_ALLOWED_ROLES } from "./constants/documents.constants";

// Search over chunks. Always built with createUserClient(token), never the admin client.
export { createSearchRepository } from "./repositories/search.repository";

export const citationController = createCitationController(
  new DefaultCitationService(new SupabaseCitationRepository()),
);

// POST /api/documents/batches (#128). The repository builds its admin client on each call, so
// importing this door never needs the environment.
export const uploadController = createUploadController(
  new DefaultUploadService(new SupabaseUploadRepository(), auditService),
);

// GET /api/documents (#494): the list on the Admin screen.
export const documentListController = createDocumentListController(
  new DefaultDocumentListService(new SupabaseDocumentListRepository()),
);

// DELETE /api/documents/:id (#132). The repository builds its admin client on each call.
export const documentRemovalController = createDocumentRemovalController(
  new DefaultDocumentRemovalService(new SupabaseDocumentRemovalRepository(), auditService),
);
