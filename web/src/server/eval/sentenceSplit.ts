import "server-only";
import {
  CITATION_MARKER_REGEX,
  extractCitationNumbers,
  stripMarkdownCodeBlocks,
} from "@/server/modules/chat";

export interface ExtractedCitedSentence {
  sentenceIndex: number;
  sentence: string;
  citationNumbers: number[];
  chunkIds: string[];
}

const ABBREVIATION_BEFORE_DOT_REGEX =
  /(?:^|[\s(])(?:P|Q|Tp|TP|v\.v|etc|e\.g|i\.e|Mr|Ms|Mrs|Dr|Prof|No|vs)$/i;
const LIST_NUMBER_PREFIX_REGEX = /^\s*(?:[-*+]\s+)?\d{1,3}$/;
const TERMINATOR_WITH_CITATIONS_REGEX =
  /([.!?])(["'\u201d\u2019)\]]*)((?:\s*\[\d+(?:\s*,\s*\d+)*\](?!\())*)[ \t]+/gu;
const LOWERCASE_START_REGEX = /^\p{Ll}/u;

function splitParagraphIntoSentences(paragraph: string): string[] {
  const trimmed = paragraph.trim();
  if (!trimmed) return [];

  const parts: string[] = [];
  let cursor = 0;

  for (const match of trimmed.matchAll(TERMINATOR_WITH_CITATIONS_REGEX)) {
    const matchIndex = match.index;
    const punct = match[1];
    const closers = match[2];
    const trailingCits = match[3];
    const afterWhitespace = matchIndex + match[0].length;
    const beforePunct = trimmed.slice(cursor, matchIndex);
    const hasTrailingCits = trailingCits.trim().length > 0;

    if (punct === "." && !hasTrailingCits) {
      if (LIST_NUMBER_PREFIX_REGEX.test(beforePunct)) {
        continue;
      }
      const nextCharSlice = trimmed.slice(afterWhitespace);
      if (
        ABBREVIATION_BEFORE_DOT_REGEX.test(beforePunct) ||
        LOWERCASE_START_REGEX.test(nextCharSlice)
      ) {
        continue;
      }
    }

    const piece = trimmed
      .slice(cursor, matchIndex + punct.length + closers.length + trailingCits.length)
      .trim();
    if (piece) parts.push(piece);
    cursor = afterWhitespace;
  }

  const tail = trimmed.slice(cursor).trim();
  if (tail) parts.push(tail);
  return parts;
}

function isCitationOnlySegment(segment: string): boolean {
  const stripped = segment
    .replace(new RegExp(CITATION_MARKER_REGEX.source, "g"), " ")
    .replaceAll(/[.,;:!?()\s]+/g, "");
  return stripped.length === 0;
}

/**
 * Split a Markdown answer into logical prose sentences/list items while ignoring fenced and indented
 * code blocks, keeping trailing `[n]` citation markers attached to their sentence, and avoiding
 * splits on common abbreviations.
 */
export function splitAnswerSentences(answer: string): string[] {
  if (!answer.trim()) return [];
  const proseOnly = stripMarkdownCodeBlocks(answer);
  const segments: string[] = [];

  for (const line of proseOnly.split(/\n+/)) {
    const lineTrimmed = line.trim();
    if (!lineTrimmed) continue;
    for (const part of splitParagraphIntoSentences(lineTrimmed)) {
      if (isCitationOnlySegment(part) && segments.length > 0) {
        segments[segments.length - 1] = `${segments[segments.length - 1]} ${part}`.trim();
      } else if (!isCitationOnlySegment(part)) {
        segments.push(part);
      }
    }
  }

  return segments;
}

/**
 * Extract every sentence from an answer that carries at least one valid citation marker pointing
 * into `citations` (number -> chunkId after #457 section merging and renumbering), or falling back
 * to `retrievedChunks[n - 1]` for pre-#457 saved results when `citations` is omitted.
 */
export function extractCitedSentences(
  answer: string,
  retrievedChunks: readonly { chunkId: string }[],
  citations?: readonly { number: number; chunkId: string }[],
): ExtractedCitedSentence[] {
  const chunkIdByNumber = citations
    ? new Map(citations.map((citation) => [citation.number, citation.chunkId]))
    : null;
  const extracted: ExtractedCitedSentence[] = [];
  for (const sentence of splitAnswerSentences(answer)) {
    const seen = new Set<number>();
    const validNumbers: number[] = [];
    const chunkIds: string[] = [];
    for (const num of extractCitationNumbers(sentence)) {
      if (seen.has(num)) continue;
      const chunkId = chunkIdByNumber
        ? chunkIdByNumber.get(num)
        : num >= 1 && num <= retrievedChunks.length
          ? retrievedChunks[num - 1].chunkId
          : undefined;
      if (chunkId === undefined) continue;
      seen.add(num);
      validNumbers.push(num);
      chunkIds.push(chunkId);
    }
    if (validNumbers.length === 0) continue;
    extracted.push({
      sentenceIndex: extracted.length,
      sentence,
      citationNumbers: validNumbers,
      chunkIds,
    });
  }
  return extracted;
}
