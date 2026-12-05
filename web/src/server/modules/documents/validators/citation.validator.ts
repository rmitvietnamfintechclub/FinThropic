import "server-only";
import { z } from "zod";

const citationIdSchema = z.uuid();

/**
 * Reads and checks the `:id` segment of `GET /api/citations/:id`.
 * Malformed percent-encoding or a non-uuid segment fails `z.uuid()` (a ZodError, which
 * `withErrorHandler` turns into 400 `invalid_request`) instead of throwing a 500.
 */
export function readCitationId(request: Request): string {
  const raw = new URL(request.url).pathname.split("/").pop() ?? "";
  let decoded: unknown;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = undefined;
  }
  return citationIdSchema.parse(decoded);
}
