import { API_ROUTES } from "@/config/api-routes";
import {
  batchCreatedDtoSchema,
  batchStatusDtoSchema,
  documentListDtoSchema,
  noContentDtoSchema,
  type BatchCreatedDto,
  type BatchRequestDto,
  type BatchStatusDto,
  type DocumentListDto,
} from "@/contracts/documents.dto";
import { getJson, putFile } from "@/utils/http";

// Service: knows which routes to call and parses what comes back with the shared contracts.

const batch = (id: string) => `${API_ROUTES.documents}/batches/${encodeURIComponent(id)}`;

/** Sends names and sizes only. The reply says where each file itself goes. */
export function createBatch(request: BatchRequestDto): Promise<BatchCreatedDto> {
  return getJson(`${API_ROUTES.documents}/batches`, batchCreatedDtoSchema, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
}

/** Straight to Storage, never through our server. */
export const sendFile = putFile;

/** Tells the server the files have arrived, so indexing starts. */
export function markUploaded(batchId: string): Promise<null> {
  return getJson(`${batch(batchId)}/uploaded`, noContentDtoSchema, { method: "POST" });
}

export function getBatch(batchId: string): Promise<BatchStatusDto> {
  return getJson(batch(batchId), batchStatusDtoSchema, { cache: "no-store" });
}

export function retryDocument(documentId: string): Promise<null> {
  return getJson(
    `${API_ROUTES.documents}/${encodeURIComponent(documentId)}/retry`,
    noContentDtoSchema,
    { method: "POST" },
  );
}

/** The current documents a new file may replace. */
export function listReplaceable(): Promise<DocumentListDto> {
  return getJson(`${API_ROUTES.documents}?versions=current&pageSize=100`, documentListDtoSchema);
}
