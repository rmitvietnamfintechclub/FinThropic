import "server-only";
import { z } from "zod";

const documentIdSchema = z.uuid();

/**
 * Reads and checks the `:id` segment of `/api/documents/:id`. Malformed percent-encoding or a
 * non-uuid segment fails `z.uuid()` (a ZodError, 400 `invalid_request` in withErrorHandler).
 */
export function readDocumentId(request: Request): string {
  const raw = new URL(request.url).pathname.split("/").pop() ?? "";
  let decoded: unknown;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = undefined;
  }
  return documentIdSchema.parse(decoded);
}
