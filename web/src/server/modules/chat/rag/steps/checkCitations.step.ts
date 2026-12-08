import "server-only";
import { logger } from "@/server/utils/logger";
import {
  CITATION_MARKER_REGEX,
  citationsForText,
  parseCitationMarkerList,
  splitMarkdownCodeSegments,
} from "../citations";
import type { RagContext, RagStep } from "../types";

const TRAILING_PUNCTUATION = /^[.,;:!?)\r\n]/;

function stripInvalidProseCitations(
  text: string,
  chunkCount: number,
  atLineStart: boolean,
  isLastSegment: boolean,
  droppedSet: Set<number>,
  droppedNumbers: number[],
): string {
  let result = "";
  let cursor = 0;

  for (const match of text.matchAll(CITATION_MARKER_REGEX)) {
    const start = match.index;
    const raw = match[0];
    const end = start + raw.length;
    const numbers = parseCitationMarkerList(match[1]);

    const valid: number[] = [];
    let hadInvalid = false;
    for (const num of numbers) {
      if (Number.isSafeInteger(num) && num >= 1 && num <= chunkCount) {
        valid.push(num);
      } else {
        hadInvalid = true;
        if (!droppedSet.has(num)) {
          droppedSet.add(num);
          droppedNumbers.push(num);
        }
      }
    }

    if (!hadInvalid) {
      result += text.slice(cursor, end);
      cursor = end;
      continue;
    }

    result += text.slice(cursor, start);
    if (valid.length > 0) {
      result += `[${valid.join(", ")}]`;
      cursor = end;
      continue;
    }

    const rest = text.slice(end);
    const startsLine = (atLineStart && result.length === 0) || result.endsWith("\n");
    if ((isLastSegment && rest.length === 0) || TRAILING_PUNCTUATION.test(rest)) {
      result = result.replace(/[ \t]+$/, "");
      cursor = end;
    } else if (/[ \t]$/.test(result) && /^[ \t]/.test(rest)) {
      result = result.replace(/[ \t]+$/, "");
      cursor = end;
    } else if (startsLine && /^[ \t]/.test(rest)) {
      const leadingSpaces = rest.match(/^[ \t]+/)?.[0].length ?? 0;
      cursor = end + leadingSpaces;
    } else {
      cursor = end;
    }
  }

  result += text.slice(cursor);
  return result;
}

function stripInvalidCitations(
  text: string,
  chunkCount: number,
): { cleaned: string; droppedNumbers: number[] } {
  const droppedSet = new Set<number>();
  const droppedNumbers: number[] = [];
  const segments = splitMarkdownCodeSegments(text);
  let cleaned = "";
  let atLineStart = true;

  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index];
    if (segment.isCode) {
      cleaned += segment.text;
    } else {
      cleaned += stripInvalidProseCitations(
        segment.text,
        chunkCount,
        atLineStart,
        index === segments.length - 1,
        droppedSet,
        droppedNumbers,
      );
    }
    atLineStart = segment.text.endsWith("\n");
  }

  return { cleaned, droppedNumbers };
}

/**
 * Every citation number must point to a retrieved chunk (#88). Out-of-range markers in prose
 * (including any standalone bracketed number outside `1..chunks.length`, such as `[2026]`) are
 * stripped from the answer text and logged (without question or answer text); inline code spans
 * and fenced code blocks are left untouched so array indexes and cell references survive intact.
 * Surviving markers are mapped to structured Citations per file type (#87). Fact-paragraph marking
 * comes next in #89.
 *
 * Owner: AI/RAG 2. PBI-010.2 (#88).
 */
export const checkCitationsStep: RagStep = {
  name: "checkCitations",
  async run(ctx: RagContext): Promise<RagContext> {
    if (ctx.outcome === "not_available" || ctx.answer === undefined) {
      return ctx;
    }

    const { cleaned, droppedNumbers } = stripInvalidCitations(ctx.answer, ctx.chunks.length);
    const citations = citationsForText(cleaned, ctx.chunks);

    if (droppedNumbers.length > 0) {
      logger.warn("chat.invalid_citations_dropped", {
        droppedNumbers,
        droppedCount: droppedNumbers.length,
        retrievedCount: ctx.chunks.length,
      });
    }

    return {
      ...ctx,
      answer: cleaned,
      citations,
    };
  },
};
