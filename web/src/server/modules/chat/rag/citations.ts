import "server-only";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmTableFromMarkdown } from "mdast-util-gfm-table";
import { gfmTable } from "micromark-extension-gfm-table";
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

export interface MarkdownCodeSegment {
  text: string;
  isCode: boolean;
}

interface MdastNodeLike {
  type: string;
  position?: { start?: { offset?: number }; end?: { offset?: number } };
  children?: unknown[];
}

/**
 * Parse Markdown using CommonMark plus GFM tables so code-span boundaries and GFM table cells match
 * `react-markdown` with `remarkGfm` across `#88` and `#89`.
 */
export function parseGfmMarkdown(text: string) {
  return fromMarkdown(text, {
    extensions: [gfmTable()],
    mdastExtensions: [gfmTableFromMarkdown()],
  });
}

function collectCodeRanges(text: string, includeInline = true): { start: number; end: number }[] {
  const tree = parseGfmMarkdown(text);
  const ranges: { start: number; end: number }[] = [];

  const visit = (node: MdastNodeLike) => {
    if (node.type === "code" || (includeInline && node.type === "inlineCode")) {
      const start = node.position?.start?.offset;
      const end = node.position?.end?.offset;
      if (typeof start === "number" && typeof end === "number" && end > start) {
        ranges.push({ start, end });
      }
      return;
    }
    if (!Array.isArray(node.children)) return;
    for (const child of node.children) {
      if (child !== null && typeof child === "object" && "type" in child) {
        visit(child as MdastNodeLike);
      }
    }
  };

  visit(tree);
  ranges.sort((a, b) => a.start - b.start);
  return ranges;
}

/**
 * Split Markdown text into alternating prose and code segments using CommonMark's AST
 * (`mdast-util-from-markdown`, the same parser under `react-markdown` on the screen).
 * By default every `code` (fenced or indented, including inside lists and blockquotes) and
 * `inlineCode` node is returned as `isCode: true` so citation extraction and stripping skip them
 * identically; pass `{ includeInline: false }` to isolate only block code spans.
 */
export function splitMarkdownCodeSegments(
  text: string,
  options?: { includeInline?: boolean },
): MarkdownCodeSegment[] {
  if (text.length === 0) return [];
  const ranges = collectCodeRanges(text, options?.includeInline ?? true);
  const segments: MarkdownCodeSegment[] = [];
  let cursor = 0;

  for (const { start, end } of ranges) {
    if (start < cursor) continue;
    if (start > cursor) {
      segments.push({ text: text.slice(cursor, start), isCode: false });
    }
    segments.push({ text: text.slice(start, end), isCode: true });
    cursor = end;
  }

  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), isCode: false });
  }
  return segments;
}

/**
 * Remove fenced and indented Markdown code blocks while keeping inline `` `code` `` spans intact so
 * downstream sentence segmentation ignores code blocks without breaking prose sentences.
 */
export function stripMarkdownCodeBlocks(text: string): string {
  if (text.length === 0) return "";
  return splitMarkdownCodeSegments(text, { includeInline: false })
    .map((segment) => (segment.isCode ? "\n" : segment.text))
    .join("");
}

/** Extract all numeric citation markers (`[1]` and `[1, 2]`) in prose, skipping code spans/blocks. */
export function extractCitationNumbers(text: string): number[] {
  return splitMarkdownCodeSegments(text)
    .filter((segment) => !segment.isCode)
    .flatMap((segment) =>
      [...segment.text.matchAll(CITATION_MARKER_REGEX)].flatMap((match) =>
        parseCitationMarkerList(match[1]).filter((n) => Number.isSafeInteger(n)),
      ),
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
