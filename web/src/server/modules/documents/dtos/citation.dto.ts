import "server-only";
import type { CitationPlaceDto, CitationSourceDto } from "@/contracts/citations.dto";
import type { CitationPlace, CitationSource } from "../interfaces/documents.interface";

function toPlaceDto(place: CitationPlace): CitationPlaceDto {
  switch (place.type) {
    case "pdf":
      return { type: "pdf", page: place.page };
    case "docx":
      return { type: "docx", section: place.section };
    case "xlsx":
      return { type: "xlsx", sheet: place.sheet, row: place.row };
    case "csv":
      return { type: "csv", row: place.row };
  }
}

// DTO: what leaves the module. Fields are copied by name so nothing internal can leak out;
// unavailable responses carry `{ available: false }` only.
export function toCitationSourceDto(source: CitationSource): CitationSourceDto {
  if (!source.available) {
    return { available: false };
  }
  return {
    available: true,
    documentName: source.documentName,
    place: toPlaceDto(source.place),
    passage: source.passage,
    ...(source.context
      ? {
          context: {
            text: source.context.text,
            passageStart: source.context.passageStart,
            passageEnd: source.context.passageEnd,
          },
        }
      : {}),
  };
}
