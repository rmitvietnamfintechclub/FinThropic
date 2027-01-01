import "server-only";
import { z } from "zod";
import {
  type CloseDocumentRequestDto,
  closeDocumentRequestDtoSchema,
  type CreateDocumentRequestDto,
  createDocumentRequestDtoSchema,
  type DocumentRequestQueryDto,
  documentRequestQueryDtoSchema,
} from "@/contracts/requests.dto";

// Every reader throws a ZodError on bad input, which withErrorHandler answers with 400 invalid_request.

const requestIdSchema = z.uuid();

/** The `:id` of `/api/requests/:id/take` and `/api/requests/:id/close`. */
export function readRequestId(request: Request): string {
  const raw = new URL(request.url).pathname.split("/").at(-2) ?? "";
  let decoded: unknown;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = undefined;
  }
  return requestIdSchema.parse(decoded);
}

/** The query of GET /api/requests. Unknown parameters are dropped. */
export function readRequestQuery(request: Request): DocumentRequestQueryDto {
  return documentRequestQueryDtoSchema.parse(Object.fromEntries(new URL(request.url).searchParams));
}

/** A body that is not JSON is read like an empty one, so both fail the schema. */
async function body(request: Request): Promise<unknown> {
  return request.json().catch(() => undefined);
}

/** The body of POST /api/requests. Unknown fields, such as a question, are dropped. */
export async function readNewRequest(request: Request): Promise<CreateDocumentRequestDto> {
  return createDocumentRequestDtoSchema.parse(await body(request));
}

/** The body of POST /api/requests/:id/close. */
export async function readClosing(request: Request): Promise<CloseDocumentRequestDto> {
  return closeDocumentRequestDtoSchema.parse(await body(request));
}
