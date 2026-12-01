import { API_ROUTES } from "@/config/api-routes";
import {
  documentDtoSchema,
  documentListDtoSchema,
  noContentDtoSchema,
  type AccessLevelDto,
  type DocumentDto,
  type DocumentListDto,
  type DocumentStatusDto,
} from "@/contracts/documents.dto";
import { getJson, queryString } from "@/utils/http";

// Service: knows which routes to call and parses what comes back with the shared contracts.

export interface DocumentFilters {
  search: string;
  status: DocumentStatusDto | "";
  accessLevel: AccessLevelDto | "";
  versions: "current" | "all";
  page: number;
}

const one = (id: string) => `${API_ROUTES.documents}/${encodeURIComponent(id)}`;

export function listDocuments(filters: DocumentFilters): Promise<DocumentListDto> {
  return getJson(`${API_ROUTES.documents}${queryString({ ...filters })}`, documentListDtoSchema, {
    cache: "no-store",
  });
}

export function reclassifyDocument(id: string, accessLevel: AccessLevelDto): Promise<DocumentDto> {
  return getJson(one(id), documentDtoSchema, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accessLevel }),
  });
}

export function deleteDocument(id: string): Promise<null> {
  return getJson(one(id), noContentDtoSchema, { method: "DELETE" });
}

export function retryDocument(id: string): Promise<null> {
  return getJson(`${one(id)}/retry`, noContentDtoSchema, { method: "POST" });
}
