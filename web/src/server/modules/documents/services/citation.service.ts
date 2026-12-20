import "server-only";
import type { Session } from "@/server/modules/auth";
import { logger } from "@/server/utils/logger";
import { DEFAULT_DOCX_SECTION } from "../constants/documents.constants";
import type {
  AccessibleChunk,
  CitationContext,
  CitationPlace,
  CitationRepository,
  CitationService,
  CitationSource,
} from "../interfaces/documents.interface";
import { joinPlaceChunks } from "../models/citationContext.model";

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

    const context = await this.contextOf(session.accessToken, chunk);
    return {
      available: true,
      documentName,
      place,
      passage: chunk.text,
      ...(context ? { context } : {}),
    };
  }

  // The text around the passage (#408), read with the same token, so Row Level Security decides
  // it exactly as it decided the passage. It is an extra: if the read fails or the cited chunk is
  // no longer among its neighbours, the passage alone is returned, as before #408.
  private async contextOf(
    accessToken: string,
    chunk: AccessibleChunk,
  ): Promise<CitationContext | null> {
    try {
      const neighbours = await this.citations.findPlaceChunks(accessToken, chunk);
      return joinPlaceChunks(neighbours, chunk.chunkIndex, chunk.fileType);
    } catch (error) {
      // Logged without any text: the document, the chunk's place in it and the reason are enough.
      logger.warn("citation context not read", {
        documentId: chunk.documentId,
        chunkIndex: chunk.chunkIndex,
        reason: error instanceof Error ? error.message : "unknown",
      });
      return null;
    }
  }
}
