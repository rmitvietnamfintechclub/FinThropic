import "server-only";
import type { AuthedHandler } from "@/server/middlewares/withAuth";
import { toCitationSourceDto } from "../dtos/citation.dto";
import type { CitationService } from "../interfaces/documents.interface";
import { readCitationId } from "../validators/citation.validator";

// Controller: HTTP in, HTTP out. Validates the citation id, calls the service with the
// server-derived session, and returns a non-cacheable DTO.
export function createCitationController(service: CitationService): AuthedHandler {
  return async function handleCitation(request, { session }) {
    const chunkId = readCitationId(request);
    const source = await service.open(chunkId, session);
    return Response.json(toCitationSourceDto(source), {
      headers: { "Cache-Control": "no-store" },
    });
  };
}
