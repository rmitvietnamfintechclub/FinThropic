import "server-only";
import { z } from "zod";
import {
  type DocumentQueryDto,
  documentQueryDtoSchema,
  type UpdateDocumentRequestDto,
  updateDocumentRequestDtoSchema,
} from "@/contracts/documents.dto";

const documentIdSchema = z.uuid();

/**
 * Reads and checks the `:id` segment of `/api/documents/:id`, `/api/documents/batches/:id` and, with
 * `action`, `/:id/<action>`. Malformed percent-encoding or a non-uuid segment fails `z.uuid()` (a
 * ZodError, 400 `invalid_request` in withErrorHandler).
 */
export function readDocumentId(request: Request, action?: "retry" | "uploaded"): string {
  const raw = new URL(request.url).pathname.split("/").at(action ? -2 : -1) ?? "";
  let decoded: unknown;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = undefined;
  }
  return documentIdSchema.parse(decoded);
}

/**
 * Reads and checks the query of GET /api/documents. A bad value is a ZodError (400
 * `invalid_request`); unknown parameters are dropped.
 */
export function readDocumentQuery(request: Request): DocumentQueryDto {
  return documentQueryDtoSchema.parse(Object.fromEntries(new URL(request.url).searchParams));
}

/**
 * Reads and checks the body of PATCH /api/documents/:id. A body that is not JSON is treated like an
 * empty one, so both are a ZodError (400 `invalid_request`); unknown fields are dropped.
 */
export async function readDocumentUpdate(request: Request): Promise<UpdateDocumentRequestDto> {
  const body: unknown = await request.json().catch(() => undefined);
  return updateDocumentRequestDtoSchema.parse(body);
}
