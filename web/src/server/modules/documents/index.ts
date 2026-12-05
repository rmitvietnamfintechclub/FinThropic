import "server-only";
import { createCitationController } from "./controllers/citation.controller";
import { SupabaseCitationRepository } from "./repositories/citation.repository";
import { DefaultCitationService } from "./services/citation.service";

// The only door into the documents module. Other modules import from here, never from inner folders.
export type * from "./interfaces/documents.interface";
export { CITATION_ALLOWED_ROLES } from "./constants/documents.constants";

// Search over chunks. Always built with createUserClient(token), never the admin client.
export { createSearchRepository } from "./repositories/search.repository";

export const citationController = createCitationController(
  new DefaultCitationService(new SupabaseCitationRepository()),
);
