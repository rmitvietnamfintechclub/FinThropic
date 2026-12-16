import "server-only";
import { auditService } from "@/server/modules/audit";
import { createCitationController } from "./controllers/citation.controller";
import { createDocumentRemovalController } from "./controllers/documentRemoval.controller";
import { SupabaseCitationRepository } from "./repositories/citation.repository";
import { SupabaseDocumentRemovalRepository } from "./repositories/documentRemoval.repository";
import { DefaultCitationService } from "./services/citation.service";
import { DefaultDocumentRemovalService } from "./services/documentRemoval.service";

// The only door into the documents module. Other modules import from here, never from inner folders.
export type * from "./interfaces/documents.interface";
export { CITATION_ALLOWED_ROLES } from "./constants/documents.constants";

// Search over chunks. Always built with createUserClient(token), never the admin client.
export { createSearchRepository } from "./repositories/search.repository";

export const citationController = createCitationController(
  new DefaultCitationService(new SupabaseCitationRepository()),
);

// DELETE /api/documents/:id (#132). The repository builds its admin client on each call.
export const documentRemovalController = createDocumentRemovalController(
  new DefaultDocumentRemovalService(new SupabaseDocumentRemovalRepository(), auditService),
);
