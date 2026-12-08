import "server-only";
import type { Session } from "@/server/modules/auth";
import { DEFAULT_DOCX_SECTION } from "../constants/documents.constants";
import type {
  AccessibleChunk,
  CitationPlace,
  CitationRepository,
  CitationService,
  CitationSource,
} from "../interfaces/documents.interface";

function isPositiveInt(value: number | null): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function buildPlace(chunk: AccessibleChunk): CitationPlace | null {
  switch (chunk.fileType) {
    case "pdf":
      return isPositiveInt(chunk.page) ? { type: "pdf", page: chunk.page } : null;
    case "docx": {
      // Paragraphs before a DOCX's first heading are stored with section = null.
      const section = chunk.section?.trim() ?? "";
      return { type: "docx", section: section.length > 0 ? section : DEFAULT_DOCX_SECTION };
    }
    case "xlsx": {
      const sheet = chunk.sheet?.trim() ?? "";
      return sheet.length > 0 && isPositiveInt(chunk.row)
        ? { type: "xlsx", sheet, row: chunk.row }
        : null;
    }
    case "csv":
      return isPositiveInt(chunk.row) ? { type: "csv", row: chunk.row } : null;
    default:
      return null;
  }
}

// Service: re-checks live document access on every open via the caller's session token.
// Refused, reclassified, non-ready, deleted, missing, or corrupt rows all collapse to
// `{ available: false }` with no document name, place, or passage.
export class DefaultCitationService implements CitationService {
  constructor(private readonly citations: CitationRepository) {}

  async open(chunkId: string, session: Session): Promise<CitationSource> {
    const chunk = await this.citations.findAccessibleChunk(session.accessToken, chunkId);
    if (!chunk) return { available: false };

    const documentName = chunk.documentName.trim();
    if (documentName.length === 0 || chunk.text.trim().length === 0) {
      return { available: false };
    }

    const place = buildPlace(chunk);
    if (!place) return { available: false };

    return {
      available: true,
      documentName,
      place,
      passage: chunk.text,
    };
  }
}
