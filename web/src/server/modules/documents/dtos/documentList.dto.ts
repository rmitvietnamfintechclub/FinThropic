import { type DocumentListDto, documentListDtoSchema } from "@/contracts/documents.dto";
import type { DocumentPage } from "../interfaces/documents.interface";

/**
 * GET /api/documents: one page, checked against the shared contract. safeParse, not parse: a ZodError
 * would reach withErrorHandler as 400, blaming the caller for our own data. The message names the
 * fields only, never their values.
 */
export function toDocumentListDto(page: DocumentPage): DocumentListDto {
  const result = documentListDtoSchema.safeParse({
    ...page,
    items: page.items.map((item) => ({
      ...item,
      // Postgres answers with an offset; the contract wants ISO 8601, sent in UTC like every list.
      createdAt: new Date(item.createdAt).toISOString(),
    })),
  });
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error(`document list breaks the contract at: ${fields}`);
  }
  return result.data;
}
