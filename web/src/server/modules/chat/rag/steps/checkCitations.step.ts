import "server-only";
import { logger } from "@/server/utils/logger";
import { buildCitation, CITATION_MARKER_REGEX, extractCitationNumbers } from "../citations";
import type { RagCitation, RagContext, RagStep } from "../types";

const TRAILING_PUNCTUATION = /^[.,;:!?)\r\n]/;

function stripInvalidCitations(
  text: string,
  chunkCount: number,
): { cleaned: string; droppedNumbers: number[] } {
  const droppedSet = new Set<number>();
  const droppedNumbers: number[] = [];
  let result = "";
  let cursor = 0;

  for (const match of text.matchAll(CITATION_MARKER_REGEX)) {
    const start = match.index;
    const raw = match[0];
    const end = start + raw.length;
    const numbers = match[1]
      .split(",")
      .map((part) => Number(part.trim()))
      .filter((n) => Number.isInteger(n));

    const valid: number[] = [];
    let hadInvalid = false;
    for (const num of numbers) {
      if (num >= 1 && num <= chunkCount) {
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
    if (rest.length === 0 || TRAILING_PUNCTUATION.test(rest)) {
      result = result.replace(/[ \t]+$/, "");
      cursor = end;
    } else if (/[ \t]$/.test(result) && /^[ \t]/.test(rest)) {
      result = result.replace(/[ \t]+$/, "");
      cursor = end;
    } else if ((result.length === 0 || result.endsWith("\n")) && /^[ \t]/.test(rest)) {
      const leadingSpaces = rest.match(/^[ \t]+/)?.[0].length ?? 0;
      cursor = end + leadingSpaces;
    } else {
      cursor = end;
    }
  }

  result += text.slice(cursor);
  return { cleaned: result, droppedNumbers };
}

function validCitationsFor(answer: string, chunks: RagContext["chunks"]): RagCitation[] {
  const seen = new Set<number>();
  const citations: RagCitation[] = [];
  for (const num of extractCitationNumbers(answer)) {
    if (seen.has(num)) continue;
    const chunk = chunks[num - 1];
    if (!chunk) continue;
    seen.add(num);
    citations.push(buildCitation(chunk, num));
  }
  return citations;
}

/**
 * Every citation number must point to a retrieved chunk (#88). Out-of-range markers are stripped
 * from the answer text and logged (without question or answer text); surviving markers are mapped
 * to structured Citations per file type (#87). Fact-paragraph marking comes next in #89.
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
    const citations = validCitationsFor(cleaned, ctx.chunks);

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
