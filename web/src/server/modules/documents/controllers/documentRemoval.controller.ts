import "server-only";
import type { AuthedHandler } from "@/server/middlewares/withAuth";
import type { DocumentRemovalService } from "../interfaces/documents.interface";
import { readDocumentId } from "../validators/document.validator";

// Controller: HTTP in, HTTP out. Runs inside withAuth and withRole(["admin"])
// (app/api/documents/[id]/route.ts), so the actor is the Admin of the session.
export function createDocumentRemovalController(service: DocumentRemovalService): {
  remove: AuthedHandler;
} {
  return {
    async remove(request, { requestId, session }) {
      const documentId = readDocumentId(request);
      const removed = await service.remove(session.userId, documentId);
      if (!removed) return Response.json({ error: "not_found", requestId }, { status: 404 });
      return new Response(null, { status: 204 });
    },
  };
}
