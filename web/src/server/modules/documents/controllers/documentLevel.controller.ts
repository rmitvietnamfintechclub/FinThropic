import "server-only";
import type { AuthedHandler } from "@/server/middlewares/withAuth";
import { toDocumentDto } from "../dtos/documentList.dto";
import type { DocumentLevelService } from "../interfaces/documents.interface";
import { readDocumentId, readDocumentUpdate } from "../validators/document.validator";

// Controller: HTTP in, HTTP out. PATCH /api/documents/:id (#133). Runs inside withAuth and
// withRole(["admin"]) (app/api/documents/[id]/route.ts), so the actor is the Admin of the session.
export function createDocumentLevelController(service: DocumentLevelService): {
  update: AuthedHandler;
} {
  return {
    async update(request, { requestId, session }) {
      const documentId = readDocumentId(request);
      const { accessLevel } = await readDocumentUpdate(request);
      const document = await service.reclassify(session.userId, documentId, accessLevel);
      if (!document) return Response.json({ error: "not_found", requestId }, { status: 404 });
      return Response.json(toDocumentDto(document), { headers: { "Cache-Control": "no-store" } });
    },
  };
}
