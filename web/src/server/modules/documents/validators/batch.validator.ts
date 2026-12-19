import { type BatchRequestDto, batchRequestDtoSchema } from "@/contracts/documents.dto";

// Validator: the shared contract decides what a valid batch is, so the upload screen and the server
// agree: 1 to 20 files, each a PDF, DOCX, XLSX or CSV of up to 20 MB, and a date for the version.

/**
 * Reads and checks the body of POST /api/documents/batches. A body that is not JSON is treated like an
 * empty one, so both end as a ZodError, which withErrorHandler turns into 400 invalid_request.
 * Unknown fields are dropped: an owner, a status or a path never reaches the service.
 */
export async function readBatchRequest(request: Request): Promise<BatchRequestDto> {
  const body: unknown = await request.json().catch(() => undefined);
  return batchRequestDtoSchema.parse(body);
}
