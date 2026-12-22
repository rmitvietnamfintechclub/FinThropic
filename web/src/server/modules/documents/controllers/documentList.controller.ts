import "server-only";
import type { AuthedHandler } from "@/server/middlewares/withAuth";
import { toDocumentListDto } from "../dtos/documentList.dto";
import type { DocumentListService } from "../interfaces/documents.interface";
import { readDocumentQuery } from "../validators/document.validator";

// Controller: HTTP in, HTTP out. GET /api/documents (#494). Runs inside withAuth and
// withRole(["admin"]) (app/api/documents/route.ts), so only an Admin gets here.
export function createDocumentListController(service: DocumentListService): {
  list: AuthedHandler;
} {
  return {
    async list(request) {
      const page = await service.list(readDocumentQuery(request));
      // Names of files that members may not see: not for a shared cache.
      return Response.json(toDocumentListDto(page), { headers: { "Cache-Control": "no-store" } });
    },
  };
}
