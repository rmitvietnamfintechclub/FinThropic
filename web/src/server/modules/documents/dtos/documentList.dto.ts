import type { z } from "zod";
import {
  type DocumentDto,
  type DocumentListDto,
  documentDtoSchema,
  documentListDtoSchema,
} from "@/contracts/documents.dto";
import type { DocumentPage, ListedDocument } from "../interfaces/documents.interface";

/**
 * Checked against the shared contract with safeParse, not parse: a ZodError would reach
 * withErrorHandler as 400, blaming the caller for our own data. The message names the fields only,
 * never their values.
 */
function checked<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error(`${what} breaks the contract at: ${fields}`);
  }
  return result.data;
}

/** Postgres answers with an offset; the contract wants ISO 8601, sent in UTC like every list. */
const inUtc = (item: ListedDocument) => ({
  ...item,
  createdAt: new Date(item.createdAt).toISOString(),
});

/** GET /api/documents: one page. */
export function toDocumentListDto(page: DocumentPage): DocumentListDto {
  return checked(documentListDtoSchema, { ...page, items: page.items.map(inUtc) }, "document list");
}

/** PATCH /api/documents/:id: the document as the list shows it. */
export function toDocumentDto(document: ListedDocument): DocumentDto {
  return checked(documentDtoSchema, inUtc(document), "document");
}
