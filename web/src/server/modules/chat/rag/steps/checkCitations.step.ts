import "server-only";
import { logger } from "@/server/utils/logger";
import {
  CITATION_MARKER_REGEX,
  mergeAndRenumberCitations,
  parseCitationMarkerList,
  splitMarkdownCodeSegments,
} from "../citations";
import { markUncitedFactBlocks } from "../factBlocks";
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
 * Check every answer block and flag uncited factual claims (`#89`), after invalid citations are
 * stripped (`#88`), valid markers are merged by document section and renumbered without gaps
 * (`#457`), and valid markers are resolved (`#87`).
 *
 * Owner: AI/RAG 2 (`#88`), AI/RAG 3 (`#89`).
 */
export const checkCitationsStep: RagStep = {
  name: "checkCitations",
  async run(ctx: RagContext): Promise<RagContext> {
    if (ctx.outcome === "not_available" || ctx.answer === undefined) {
      return ctx;
    }

    const { cleaned, droppedNumbers } = stripInvalidCitations(ctx.answer, ctx.chunks.length);
    const { text: answer, citations } = mergeAndRenumberCitations(cleaned, ctx.chunks);
    const answerBlocks = markUncitedFactBlocks(answer, citations.length);

    if (droppedNumbers.length > 0) {
      logger.warn("chat.invalid_citations_dropped", {
        droppedNumbers,
        droppedCount: droppedNumbers.length,
        retrievedCount: ctx.chunks.length,
      });
    }

    const totalBlocks = answerBlocks.length;
    const proseBlocks = answerBlocks.filter(
      (block) =>
        block.kind === "paragraph" || block.kind === "list_item" || block.kind === "table_row",
    ).length;
    const markedBlocks = answerBlocks.filter((block) => block.noSource).length;
    const markedRate = proseBlocks === 0 ? 0 : Number((markedBlocks / proseBlocks).toFixed(4));

    // Structured counts only (never question, answer, or chunk text, per ADR 0008).
    logger.info("chat.no_source_blocks", {
      totalBlocks,
      proseBlocks,
      markedBlocks,
      markedRate,
    });

    return {
      ...ctx,
      answer,
      citations,
      answerBlocks,
    };
  },
};
