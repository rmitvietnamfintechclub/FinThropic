import "server-only";
import type {
  CitationContext,
  DocumentFileType,
  PlaceChunk,
} from "../interfaces/documents.interface";

// Model: rebuilds the text of one page, section or sheet block from its chunks (#408). Pure, so it is
// tested on its own.
//
// How ingest cut it (ingest/steps/chunk.py): each chunk after the first of a place starts with the
// last whole words of the one before it (about 20% of the target, CHUNK_OVERLAP_RATIO), and every
// chunk is trimmed. A spreadsheet block also repeats its header line at the top of every piece.

/** Shorter matches are treated as chance, not overlap: a short word can end one chunk and start the next. */
const MIN_OVERLAP_CHARS = 8;
/** Above the real overlap (60 tokens, about 240 characters) with room to spare. */
const MAX_OVERLAP_CHARS = 1000;
/** The panel shows at most this much; a longer place is cut around the passage. */
export const MAX_CONTEXT_CHARS = 6000;
const CUT_MARK = "…";

/** How far before the end of the joined text an overlap may stop: ingest leaves out the last word. */
const MAX_OVERLAP_SHORTFALL = 200;

/**
 * Where the start of `next` already sits near the end of `text`: the longest start of `next` that
 * ends at a word end and is found in the last MAX_OVERLAP_CHARS of `text`, stopping at most
 * MAX_OVERLAP_SHORTFALL characters before its end. Not always a plain suffix: ingest takes whole
 * words from the end of the previous piece, and can leave out its last word or line. When the word
 * left out is the same as the next piece's first word ("ban ban"), the join keeps it once: the
 * text cannot tell the two cases apart, and the highlight is still right.
 */
function findOverlap(text: string, next: string): { at: number; length: number } | null {
  const tailStart = Math.max(0, text.length - MAX_OVERLAP_CHARS);
  const tail = text.slice(tailStart);
  for (let length = Math.min(next.length, tail.length); length >= MIN_OVERLAP_CHARS; length--) {
    if (length !== next.length && !/\s/.test(next.charAt(length))) continue;
    const at = tail.lastIndexOf(next.slice(0, length));
    if (at !== -1 && tail.length - (at + length) <= MAX_OVERLAP_SHORTFALL) {
      return { at: tailStart + at, length };
    }
  }
  return null;
}

/** The header line every chunk of a spreadsheet block repeats, or null. */
function repeatedHeader(chunks: PlaceChunk[], fileType: DocumentFileType): string | null {
  if ((fileType !== "xlsx" && fileType !== "csv") || chunks.length < 2) return null;
  const firstLine = (text: string) => text.split("\n", 1)[0] ?? "";
  const header = firstLine(chunks[0]?.text ?? "");
  if (!header.trim()) return null;
  return chunks.every((chunk) => chunk.text.includes("\n") && firstLine(chunk.text) === header)
    ? header
    : null;
}

/** Cuts a long text to MAX_CONTEXT_CHARS around the passage, at spaces, and marks the cuts. */
function aroundPassage(context: CitationContext): CitationContext {
  const { text, passageStart, passageEnd } = context;
  if (text.length <= MAX_CONTEXT_CHARS) return context;
  const room = Math.max(0, MAX_CONTEXT_CHARS - (passageEnd - passageStart));
  let from = Math.max(0, passageStart - Math.floor(room / 2));
  let to = Math.min(text.length, passageEnd + Math.ceil(room / 2));
  if (from > 0) {
    const space = text.indexOf(" ", from);
    if (space !== -1 && space < passageStart) from = space + 1;
  }
  if (to < text.length) {
    const space = text.lastIndexOf(" ", to);
    if (space > passageEnd) to = space;
  }
  const before = from > 0 ? CUT_MARK : "";
  const after = to < text.length ? CUT_MARK : "";
  return {
    text: `${before}${text.slice(from, to)}${after}`,
    passageStart: passageStart - from + before.length,
    passageEnd: passageEnd - from + before.length,
  };
}

/**
 * Joins the chunks of one place in order and finds the cited one in the result. Returns null when the
 * cited chunk is not among them (it changed between the two reads), so the caller shows the passage
 * alone. The highlight runs from the start of the cited chunk (its repeated words included) to its
 * end, minus a repeated header; it can also take in a last word of the chunk before that ingest
 * left out of the overlap.
 */
export function joinPlaceChunks(
  chunks: PlaceChunk[],
  citedIndex: number,
  fileType: DocumentFileType,
): CitationContext | null {
  const ordered = [...chunks].sort((a, b) => a.chunkIndex - b.chunkIndex);
  const header = repeatedHeader(ordered, fileType);
  let text = "";
  let span: { start: number; end: number } | null = null;

  ordered.forEach((chunk, position) => {
    const piece =
      position > 0 && header !== null ? chunk.text.slice(header.length + 1) : chunk.text;
    let start = 0;
    if (position === 0) {
      text = piece;
    } else {
      const overlap = findOverlap(text, piece);
      if (overlap) {
        // The repeated words stay once; the highlight starts where they start.
        start = overlap.at;
        text += piece.slice(overlap.length);
      } else {
        text += "\n";
        start = text.length;
        text += piece;
      }
    }
    if (chunk.chunkIndex === citedIndex) span = { start, end: text.length };
  });

  if (span === null) return null;
  const { start, end }: { start: number; end: number } = span;
  // An empty highlight would break the contract (passageStart < passageEnd) and fail the whole
  // citation; the passage alone is the safe answer.
  if (end <= start) return null;
  return aroundPassage({ text, passageStart: start, passageEnd: end });
}
