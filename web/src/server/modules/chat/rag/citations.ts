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

export interface MarkdownCodeSegment {
  text: string;
  isCode: boolean;
}

const LIST_MARKER_REGEX = /^[ ]{0,3}(?:[-+*]|\d{1,9}[.)])(?:[ \t]+|$)/;

/** Count leading indentation in CommonMark columns (tabs advance to the next multiple of 4). */
function leadingIndentColumns(line: string): { columns: number; contentIndex: number } {
  let columns = 0;
  let idx = 0;
  while (idx < line.length) {
    const ch = line[idx];
    if (ch === " ") {
      columns += 1;
      idx += 1;
    } else if (ch === "\t") {
      columns += 4 - (columns % 4);
      idx += 1;
    } else {
      break;
    }
  }
  return { columns, contentIndex: idx };
}

function isBlankLine(line: string): boolean {
  return line.trim().length === 0;
}

function isIndentedCodeLine(line: string): boolean {
  const { columns, contentIndex } = leadingIndentColumns(line);
  return columns >= 4 && contentIndex < line.length;
}

/**
 * Split Markdown text into alternating prose and code segments (fenced code blocks using
 * 3+ backticks or tildes, CommonMark indented code blocks of 4+ columns after a blank line
 * outside a list, and inline backtick code spans). Unmatched backticks stay prose.
 * Used by citation extraction and citation stripping so code indexes like `values[5]`,
 * fenced snippets like `arr[7]`, or indented blocks like `cells[9]` are never treated as citations.
 */
export function splitMarkdownCodeSegments(text: string): MarkdownCodeSegment[] {
  const segments: MarkdownCodeSegment[] = [];
  let proseStart = 0;
  let i = 0;
  let canStartIndentedCode = true;
  let inList = false;

  const flushProse = (end: number) => {
    if (end > proseStart) {
      segments.push({ text: text.slice(proseStart, end), isCode: false });
    }
  };

  while (i < text.length) {
    const atLineStart = i === 0 || text[i - 1] === "\n";

    if (atLineStart) {
      const lineEnd = text.indexOf("\n", i);
      const nextLineStart = lineEnd === -1 ? text.length : lineEnd + 1;
      const line = text.slice(i, lineEnd === -1 ? text.length : lineEnd).replace(/\r$/, "");

      // 1. Fenced code block at start of line (0-3 optional leading spaces + 3+ ` or ~).
      let indentEnd = 0;
      while (indentEnd < line.length && indentEnd < 3 && line[indentEnd] === " ") {
        indentEnd += 1;
      }
      const fenceChar = line[indentEnd];
      if (fenceChar === "`" || fenceChar === "~") {
        let fenceEnd = indentEnd;
        while (fenceEnd < line.length && line[fenceEnd] === fenceChar) {
          fenceEnd += 1;
        }
        const fenceLen = fenceEnd - indentEnd;
        const info = line.slice(fenceEnd);
        // CommonMark: backtick fence info strings may not contain backticks.
        if (fenceLen >= 3 && (fenceChar === "~" || !info.includes("`"))) {
          flushProse(i);
          let cursor = nextLineStart;
          while (cursor < text.length) {
            const nextNewline = text.indexOf("\n", cursor);
            const curLineEnd = nextNewline === -1 ? text.length : nextNewline;
            const curLine = text.slice(cursor, curLineEnd).replace(/\r$/, "");
            let closeIndent = 0;
            while (
              closeIndent < curLine.length &&
              closeIndent < 3 &&
              curLine[closeIndent] === " "
            ) {
              closeIndent += 1;
            }
            let closeEnd = closeIndent;
            while (closeEnd < curLine.length && curLine[closeEnd] === fenceChar) {
              closeEnd += 1;
            }
            const isClosingFence =
              closeEnd - closeIndent >= fenceLen && /^[ \t]*$/.test(curLine.slice(closeEnd));
            cursor = nextNewline === -1 ? text.length : nextNewline + 1;
            if (isClosingFence) break;
          }
          segments.push({ text: text.slice(i, cursor), isCode: true });
          i = cursor;
          proseStart = i;
          canStartIndentedCode = false;
          inList = false;
          continue;
        }
      }

      // 2. CommonMark indented code block: 4+ columns at start of text or after a blank line,
      // outside a list. Continues across intermediate blank lines only if another indented line follows.
      if (canStartIndentedCode && !inList && isIndentedCodeLine(line)) {
        flushProse(i);
        let codeEnd = nextLineStart;
        let scan = nextLineStart;
        while (scan < text.length) {
          const scanNewline = text.indexOf("\n", scan);
          const scanNext = scanNewline === -1 ? text.length : scanNewline + 1;
          const scanLine = text
            .slice(scan, scanNewline === -1 ? text.length : scanNewline)
            .replace(/\r$/, "");
          if (isIndentedCodeLine(scanLine)) {
            codeEnd = scanNext;
            scan = scanNext;
          } else if (isBlankLine(scanLine)) {
            scan = scanNext;
          } else {
            break;
          }
        }
        segments.push({ text: text.slice(i, codeEnd), isCode: true });
        i = codeEnd;
        proseStart = i;
        canStartIndentedCode = false;
        inList = false;
        continue;
      }

      // 3. Blank line: enables an indented code block on the next non-blank line (outside a list).
      if (isBlankLine(line)) {
        canStartIndentedCode = true;
        i = nextLineStart;
        continue;
      }

      // 4. Non-blank prose line: update list state before scanning inline backticks.
      canStartIndentedCode = false;
      if (LIST_MARKER_REGEX.test(line)) {
        inList = true;
      } else if (leadingIndentColumns(line).columns < 4) {
        inList = false;
      }
    }

    // 5. Inline code span: k backticks closed by the next exact run of k backticks.
    if (text[i] === "`") {
      let tickEnd = i;
      while (tickEnd < text.length && text[tickEnd] === "`") {
        tickEnd += 1;
      }
      const tickLen = tickEnd - i;
      let search = tickEnd;
      let closeEnd = -1;
      while (search < text.length) {
        const nextTick = text.indexOf("`", search);
        if (nextTick === -1) break;
        let runEnd = nextTick;
        while (runEnd < text.length && text[runEnd] === "`") {
          runEnd += 1;
        }
        if (runEnd - nextTick === tickLen) {
          closeEnd = runEnd;
          break;
        }
        search = runEnd;
      }
      if (closeEnd !== -1) {
        flushProse(i);
        segments.push({ text: text.slice(i, closeEnd), isCode: true });
        i = closeEnd;
        proseStart = i;
        continue;
      }
      // Unmatched backtick run stays literal prose; skip past the run so we don't re-scan inside it.
      i = tickEnd;
      continue;
    }

    i += 1;
  }

  flushProse(text.length);
  return segments;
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
