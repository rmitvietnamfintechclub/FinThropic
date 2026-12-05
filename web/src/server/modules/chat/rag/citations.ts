import "server-only";
import type { RagChunk, RagCitation } from "./types";

/**
 * Matches numeric citation markers such as `[1]` and comma lists `[1, 2]`,
 * excluding Markdown links like `[1](https://...)`.
 */
export const CITATION_MARKER_REGEX = /\[(\d+(?:\s*,\s*\d+)*)\](?!\()/g;

/** Matches the header line written by `ingest/steps/parse_sheet.py`: `[<sheet or CSV>, rows <first>-<last>]`. */
const SHEET_ROWS_HEADER_REGEX = /^\[[^\]\n]+,\s*rows\s+(\d+)-(\d+)\]/;

export type CitationChunkInput = Pick<
  RagChunk,
  "chunkId" | "documentName" | "page" | "section" | "sheet" | "row" | "rowEnd"
> & { text?: string };

export type BuiltCitation = Omit<RagCitation, "number">;

/** Parse the comma-separated integer list captured inside a citation marker (e.g. `"1, 2"`). */
export function parseCitationMarkerList(rawList: string): number[] {
  return rawList.split(",").map((part) => Number(part.trim()));
}

/** Extract all numeric citation markers (`[1]` and `[1, 2]`) in order of appearance. */
export function extractCitationNumbers(text: string): number[] {
  return [...text.matchAll(CITATION_MARKER_REGEX)].flatMap((match) =>
    parseCitationMarkerList(match[1]).filter((n) => Number.isSafeInteger(n)),
  );
}

/** Map each valid `[n]` marker in `text` (deduplicated in order of first use) to its built Citation. */
export function citationsForText(text: string, chunks: readonly RagChunk[]): RagCitation[] {
  const seen = new Set<number>();
  const citations: RagCitation[] = [];
  for (const num of extractCitationNumbers(text)) {
    if (seen.has(num)) continue;
    const chunk = chunks[num - 1];
    if (!chunk) continue;
    seen.add(num);
    citations.push(buildCitation(chunk, num));
  }
  return citations;
}

function resolveRowEnd(chunk: CitationChunkInput, startRow: number): number | null {
  if (
    typeof chunk.rowEnd === "number" &&
    Number.isInteger(chunk.rowEnd) &&
    chunk.rowEnd >= startRow
  ) {
    return chunk.rowEnd;
  }
  if (!chunk.text) return null;
  const match = SHEET_ROWS_HEADER_REGEX.exec(chunk.text);
  if (!match) return null;
  const headerStart = Number(match[1]);
  const headerEnd = Number(match[2]);
  if (headerStart === startRow && headerEnd >= startRow) {
    return headerEnd;
  }
  return null;
}

function formatRowRange(startRow: number, endRow: number | null): string {
  return endRow !== null && endRow > startRow ? `rows ${startRow} to ${endRow}` : `row ${startRow}`;
}

/**
 * Format the human-readable Citation Label for a chunk per file type (#87):
 * - PDF (`page`): `"page 3"`
 * - DOCX (`section`): `"section 3.2 Budget"` (never doubles an existing `"section "` prefix)
 * - XLSX (`sheet` + `row`): `"sheet Events, rows 4 to 9"` or `"sheet Events, row 4"`
 * - CSV (`row` without `sheet`): `"rows 4 to 9"` or `"row 4"`
 */
export function formatCitationLabel(chunk: CitationChunkInput): string | undefined {
  if (typeof chunk.page === "number") {
    return `page ${chunk.page}`;
  }
  const section = chunk.section?.trim();
  if (section) {
    return /^section\b/i.test(section) ? section : `section ${section}`;
  }
  const sheet = chunk.sheet?.trim();
  if (sheet) {
    if (typeof chunk.row === "number") {
      const endRow = resolveRowEnd(chunk, chunk.row);
      return `sheet ${sheet}, ${formatRowRange(chunk.row, endRow)}`;
    }
    return `sheet ${sheet}`;
  }
  if (typeof chunk.row === "number") {
    const endRow = resolveRowEnd(chunk, chunk.row);
    return formatRowRange(chunk.row, endRow);
  }
  return undefined;
}

/** Build a structured Citation with its file-type Citation Label (#87). */
export function buildCitation(chunk: CitationChunkInput): BuiltCitation;
export function buildCitation(chunk: CitationChunkInput, number: number): RagCitation;
export function buildCitation(
  chunk: CitationChunkInput,
  number?: number,
): BuiltCitation | RagCitation {
  const label = formatCitationLabel(chunk);
  const section = chunk.section?.trim();
  const sheet = chunk.sheet?.trim();
  const base: BuiltCitation = {
    chunkId: chunk.chunkId,
    documentName: chunk.documentName,
    page: chunk.page,
    ...(label !== undefined ? { label } : {}),
    ...(section ? { section } : {}),
    ...(sheet ? { sheet } : {}),
    ...(typeof chunk.row === "number" ? { row: chunk.row } : {}),
  };
  return number !== undefined ? { number, ...base } : base;
}
