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
  | "chunkId"
  | "documentId"
  | "documentName"
  | "page"
  | "section"
  | "sheet"
  | "row"
  | "rowEnd"
  | "version"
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

function normalizeKeyPart(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

function buildCitationPlaceKey(chunk: CitationChunkInput): string {
  if (typeof chunk.page === "number") {
    return `page:${chunk.page}`;
  }
  const section = normalizeKeyPart(chunk.section);
  if (section.length > 0) {
    return `section:${section}`;
  }
  const sheet = normalizeKeyPart(chunk.sheet);
  const row = typeof chunk.row === "number" ? chunk.row : null;
  if (sheet.length > 0 || row !== null) {
    const resolvedRowEnd = row !== null ? resolveRowEnd(chunk, row) : null;
    const rowEnd =
      row !== null && resolvedRowEnd !== null && resolvedRowEnd > row ? resolvedRowEnd : null;
    return `sheet:${sheet}|row:${row ?? ""}|rowEnd:${rowEnd ?? ""}`;
  }
  // Headingless DOCX paragraphs have no location fields; they share one dedicated null-place key
  // per document without colliding with a real section heading.
  return "place:none";
}

/**
 * Stable identity of a citation source: one document plus one place (page, heading, sheet row block,
 * or the shared headingless null place). Chunks that share this key merge into one
 * source even when they are separate pieces of the same section (#457).
 */
export function buildCitationSectionKey(chunk: CitationChunkInput): string {
  const documentKey = chunk.documentId ?? chunk.documentName.trim();
  return `${documentKey}\u0000${buildCitationPlaceKey(chunk)}`;
}

const INDEX_KEY_PREFIX = "chunk-index:";

/**
 * Assigns gap-free citation numbers 1..k in order of first appearance, merging chunks that share a
 * section key. Plain numeric input gives each chunk index a distinct key for isolated stream tests.
 */
export class CitationNumbering {
  readonly chunkCount: number;
  private readonly chunks: readonly CitationChunkInput[] | null;
  private readonly numberByKey = new Map<string, number>();
  private readonly citationsList: RagCitation[] = [];

  constructor(chunksOrCount: number | readonly CitationChunkInput[]) {
    if (typeof chunksOrCount === "number") {
      this.chunks = null;
      this.chunkCount = Math.max(0, Math.trunc(chunksOrCount));
    } else {
      this.chunks = chunksOrCount;
      this.chunkCount = chunksOrCount.length;
    }
  }

  isValid(rawNumber: number): boolean {
    return Number.isSafeInteger(rawNumber) && rawNumber >= 1 && rawNumber <= this.chunkCount;
  }

  /** Map a 1-based chunk number to its sequential source number, assigning on first use. */
  numberOf(rawNumber: number): number | null {
    if (!this.isValid(rawNumber)) return null;
    if (this.chunks) {
      const chunk = this.chunks[rawNumber - 1];
      return this.numberForKey(buildCitationSectionKey(chunk), chunk);
    }
    return this.numberForKey(`${INDEX_KEY_PREFIX}${rawNumber}`);
  }

  private numberForKey(key: string, chunk?: CitationChunkInput): number {
    const existing = this.numberByKey.get(key);
    if (existing !== undefined) return existing;
    const number = this.numberByKey.size + 1;
    this.numberByKey.set(key, number);
    if (chunk) {
      this.citationsList.push(buildCitation(chunk, number));
    }
    return number;
  }

  get citations(): readonly RagCitation[] {
    return this.citationsList;
  }
}

/**
 * Renumber one citation marker's raw numbers, dropping invalid chunks and duplicates already seen in
 * the current contiguous bracket run (resetting on any non-citation character including whitespace).
 */
export function mapMarkerNumbers(
  numbering: CitationNumbering,
  rawNumbers: readonly number[],
  runSeen: Set<number>,
): number[] {
  const mapped: number[] = [];
  for (const raw of rawNumbers) {
    const number = numbering.numberOf(raw);
    if (number === null || runSeen.has(number)) continue;
    runSeen.add(number);
    mapped.push(number);
  }
  return mapped;
}

/**
 * Merge citations by document section and renumber prose markers sequentially in order of first
 * appearance (#457). Code blocks, inline code, and Markdown links are left untouched.
 */
export function mergeAndRenumberCitations(
  text: string,
  chunks: readonly RagChunk[],
): { text: string; citations: RagCitation[] } {
  if (text.length === 0) return { text: "", citations: [] };
  const numbering = new CitationNumbering(chunks);
  const segments = splitMarkdownCodeSegments(text);
  let mergedText = "";
  let runSeen: Set<number> | null = null;

  for (const segment of segments) {
    if (segment.isCode) {
      mergedText += segment.text;
      runSeen = null;
      continue;
    }

    let cursor = 0;
    for (const match of segment.text.matchAll(CITATION_MARKER_REGEX)) {
      const start = match.index;
      if (start !== cursor || runSeen === null) {
        runSeen = new Set<number>();
      }
      mergedText += segment.text.slice(cursor, start);
      const mapped = mapMarkerNumbers(numbering, parseCitationMarkerList(match[1]), runSeen);
      if (mapped.length > 0) {
        mergedText += `[${mapped.join(", ")}]`;
      }
      cursor = start + match[0].length;
    }
    const rest = segment.text.slice(cursor);
    if (rest.length > 0) {
      runSeen = null;
    }
    mergedText += rest;
  }

  return { text: mergedText, citations: [...numbering.citations] };
}

function formatRowRange(startRow: number, endRow: number | null): string {
  return endRow !== null && endRow > startRow ? `rows ${startRow} to ${endRow}` : `row ${startRow}`;
}

/**
 * The human-readable Citation Label: the place, then the document's date or academic year when it has
 * one (#135), for example `"page 3, version 2025-10-01"`.
 */
export function formatCitationLabel(chunk: CitationChunkInput): string | undefined {
  const version = chunk.version ? `version ${chunk.version}` : undefined;
  return [formatPlace(chunk), version].filter(Boolean).join(", ") || undefined;
}

/**
 * Format the place of a chunk per file type (#87):
 * - PDF (`page`): `"page 3"`
 * - DOCX (`section`): `"section 3.2 Budget"` (never doubles an existing `"section "` prefix)
 * - XLSX (`sheet` + `row`): `"sheet Events, rows 4 to 9"` or `"sheet Events, row 4"`
 * - CSV (`row` without `sheet`): `"rows 4 to 9"` or `"row 4"`
 */
function formatPlace(chunk: CitationChunkInput): string | undefined {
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
