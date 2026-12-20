import "server-only";
import { batchCreatedDtoSchema } from "@/contracts/documents.dto";
import type { AuthedHandler } from "@/server/middlewares/withAuth";
import { SupersededNotFoundError } from "../errors";
import type { UploadService } from "../interfaces/documents.interface";
import { readBatchRequest } from "../validators/batch.validator";

// Controller: HTTP in, HTTP out. It runs inside withAuth and withRole(["admin"])
// (app/api/documents/batches/route.ts), so the session is an Admin's, and the owner of every file
// comes from that session, never from the body.
export function createUploadController(service: UploadService): { createBatch: AuthedHandler } {
  return {
    async createBatch(request, { requestId, session }) {
      const input = await readBatchRequest(request);
      try {
        const created = await service.createBatch(session.userId, input);
        // Parsed with the shared contract on the way out, so the screen gets exactly that shape.
        return Response.json(batchCreatedDtoSchema.parse(created), { status: 201 });
      } catch (error) {
        if (error instanceof SupersededNotFoundError) {
          return Response.json({ error: "invalid_request", requestId }, { status: 400 });
        }
        throw error;
      }
    },
  };
}
