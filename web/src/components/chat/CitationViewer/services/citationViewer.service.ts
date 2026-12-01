import { API_ROUTES } from "@/config/api-routes";
import { citationSourceDtoSchema, type CitationSourceDto } from "@/contracts/citations.dto";
import { getJson } from "@/utils/http";

// Service: knows which routes to call and parses what comes back with the shared contracts.

/** The cited passage. The server checks the reader's level again on every call. */
export function getCitationSource(chunkId: string): Promise<CitationSourceDto> {
  return getJson(
    `${API_ROUTES.citations}/${encodeURIComponent(chunkId)}`,
    citationSourceDtoSchema,
    // Never an earlier answer: access may have changed.
    { cache: "no-store" },
  );
}
