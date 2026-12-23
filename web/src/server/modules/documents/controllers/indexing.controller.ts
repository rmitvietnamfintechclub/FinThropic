import "server-only";
import { batchStatusDtoSchema } from "@/contracts/documents.dto";
import type { AuthedHandler } from "@/server/middlewares/withAuth";
import type { IndexingService, QueueResult } from "../interfaces/documents.interface";
import { readDocumentId } from "../validators/document.validator";

const NO_STORE = { "Cache-Control": "no-store" };

const refusal = (result: Exclude<QueueResult, "queued">, requestId: string) =>
  Response.json({ error: result, requestId }, { status: result === "not_found" ? 404 : 409 });

// Controller: HTTP in, HTTP out. Runs inside withAuth and withRole(["admin"]) (app/api/documents/**).
export function createIndexingController(
  service: IndexingService,
): Record<"uploaded" | "status" | "retry", AuthedHandler> {
  return {
    async uploaded(request, { requestId }) {
      const result = await service.confirmUpload(readDocumentId(request, "uploaded"));
      return result === "queued" ? new Response(null, { status: 204 }) : refusal(result, requestId);
    },
    async status(request, { requestId }) {
      const batchId = readDocumentId(request);
      const files = await service.status(batchId);
      if (!files) return refusal("not_found", requestId);
      // The contract drops the storage path on the way out.
      return Response.json(batchStatusDtoSchema.parse({ batchId, files }), { headers: NO_STORE });
    },
    async retry(request, { requestId }) {
      const result = await service.retry(readDocumentId(request, "retry"));
      return result === "queued" ? new Response(null, { status: 202 }) : refusal(result, requestId);
    },
  };
}
