import "server-only";
import { fromMarkdown } from "mdast-util-from-markdown";
import { logger } from "@/server/utils/logger";
import {
  CITATION_MARKER_REGEX,
  citationsForText,
  parseCitationMarkerList,
  splitMarkdownCodeSegments,
} from "../citations";
import type { AnswerBlock, RagContext, RagStep } from "../types";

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
 * stripped (`#88`) and valid markers are resolved (`#87`).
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
    const citations = citationsForText(cleaned, ctx.chunks);
    const answerBlocks = markUncitedFactBlocks(cleaned, ctx.chunks.length);

    if (droppedNumbers.length > 0) {
      logger.warn("chat.invalid_citations_dropped", {
        droppedNumbers,
        droppedCount: droppedNumbers.length,
        retrievedCount: ctx.chunks.length,
      });
    }

    const totalBlocks = answerBlocks.length;
    const proseBlocks = answerBlocks.filter(
      (block) => block.kind === "paragraph" || block.kind === "list_item",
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
      answer: cleaned,
      citations,
      answerBlocks,
    };
  },
};

interface MdastNodeLike {
  type: string;
  value?: unknown;
  position?: { start?: { offset?: number }; end?: { offset?: number } };
  children?: unknown[];
}

const LEADING_STRUCTURAL_LABEL_PATTERN =
  /^(?:step|part|section|phase|option|item|bước|phần|mục)\s+\d+\s*:[ \t]*/gimu;

const ENGLISH_MONTH_PATTERN =
  /\b(?:January|February|March|April|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\b/;

const CONTEXTUAL_MAY_PATTERN =
  /\b(?:in|by|on|before|after|until|during|from|to|since|of)\s+May\b|\bMay\s+\d/;

const ENGLISH_WEEKDAY_PATTERN = /\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/;

const ENGLISH_SCHEDULE_PATTERN =
  /\b(?:daily|weekly|biweekly|monthly|quarterly|annually|yearly|every\s+(?:day|week|month|year|semester))\b/i;

const VIETNAMESE_CAPITALIZED_WEEKDAY_PATTERN =
  /(?:^|[^\p{L}])[Tt]hứ\s+(?:Hai|Ba|Tư|Năm|Sáu|Bảy)(?=$|[^\p{L}])/u;

const VIETNAMESE_CONTEXTUAL_WEEKDAY_PATTERN =
  /(?:^|[^\p{L}])(?:vào|ngày|sáng|trưa|chiều|tối|đêm|hôm|mỗi|hàng|từ|đến|tới|trước|sau)\s+thứ\s+(?:hai|ba|tư|năm|sáu|bảy)(?=$|[^\p{L}])/iu;

const VIETNAMESE_DATE_SCHEDULE_PATTERN =
  /(?:^|[^\p{L}])(?:chủ\s+nhật|tháng\s+(?:một|hai|ba|tư|năm|sáu|bảy|tám|chín|mười(?:\s+(?:một|hai))?|giêng|chạp)|học\s+kỳ\s+(?:một|hai|ba|xuân|hè|thu|đông)|(?:hàng|mỗi)\s+(?:ngày|tuần|tháng|quý|năm|học\s+kỳ))(?=$|[^\p{L}])/iu;

const ENGLISH_QUANTITY_PATTERN =
  /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|half|quarter|double|triple)\s+(?:percent|per\s+cent|days?|weeks?|months?|years?|hours?|minutes?|semesters?|members?|people|students?|votes?|approvals?|signatures?|times?|rounds?|tiers?|levels?|copies|pages?|vnd|usd|dollars?)\b/i;

const VIET_BASE_NUMBER = "(?:một|hai|ba|bốn|năm|sáu|bảy|tám|chín|mười|nửa)";
const VIET_MOD_NUMBER = "(?:một|mốt|hai|ba|bốn|tư|năm|lăm|sáu|bảy|tám|chín)";
const VIETNAMESE_QUANTITY_PATTERN = new RegExp(
  `(?:^|[^\\p{L}])(?:${VIET_BASE_NUMBER}(?:\\s+(?:mươi|trăm|nghìn|ngàn|triệu|tỷ)(?:\\s+(?:lẻ\\s+)?${VIET_MOD_NUMBER})?)?|trăm|nghìn|ngàn|triệu|tỷ)\\s+(?:phần\\s+trăm|ngày|tuần|tháng|năm|giờ|phút|học\\s+kỳ|thành\\s+viên|người|phiếu|lần|vòng|mức|trang|đồng|triệu|nghìn|ngàn)(?=$|[^\\p{L}])`,
  "iu",
);

const ACRONYM_PATTERN = /\b[A-Z]{2,}(?:-[A-Z0-9]+)*\b/g;

const IGNORED_PROSE_ACRONYMS = new Set(["OK"]);
const IGNORED_LEAD_IN_ACRONYMS = new Set(["NOTE", "TIP", "IMPORTANT", "WARNING", "SUMMARY", "FAQ"]);

const MULTI_WORD_PROPER_NOUN_PATTERN = /(?<!\p{L})\p{Lu}\p{Ll}+(?:\s+\p{Lu}\p{Ll}+)+(?!\p{L})/gu;

const TITLE_CASE_WORD_PATTERN = /^\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)*$/u;

const PASCAL_CASE_NAME_PATTERN = /^\p{Lu}[\p{Ll}\p{N}]*\p{Lu}[\p{L}\p{N}]*$/u;

const COMMON_SENTENCE_STARTERS = new Set([
  "The",
  "This",
  "These",
  "Those",
  "Here",
  "There",
  "Please",
  "Note",
  "Summary",
  "Overview",
  "Steps",
  "If",
  "When",
  "While",
  "After",
  "Before",
  "For",
  "To",
  "In",
  "On",
  "At",
  "As",
  "All",
  "Each",
  "Every",
  "Some",
  "Many",
  "Most",
  "No",
  "Not",
  "You",
  "We",
  "They",
  "It",
  "Your",
  "Our",
  "Their",
  "Các",
  "Những",
  "Đây",
  "Dưới",
  "Lưu",
  "Tóm",
  "Nếu",
  "Khi",
  "Sau",
  "Trước",
  "Để",
  "Trong",
  "Với",
  "Bạn",
  "Chúng",
  "Mọi",
  "Không",
  "Có",
  "Một",
]);

function isMdastNode(value: unknown): value is MdastNodeLike {
  return value !== null && typeof value === "object" && "type" in value;
}

function childNodes(node: MdastNodeLike): MdastNodeLike[] {
  return Array.isArray(node.children) ? node.children.filter(isMdastNode) : [];
}

function extractParagraphProse(node: MdastNodeLike, includeLinkText: boolean): string {
  if (node.type === "text") {
    return typeof node.value === "string" ? node.value : "";
  }
  if (node.type === "break") {
    return "\n";
  }
  if (node.type === "inlineCode" || node.type === "image" || node.type === "html") {
    return " ";
  }
  if (node.type === "link" && !includeLinkText) {
    return " ";
  }
  return childNodes(node)
    .map((child) => extractParagraphProse(child, includeLinkText))
    .join("");
}

function hasValidCitationMarker(proseForCitations: string, chunkCount: number): boolean {
  if (chunkCount <= 0) return false;
  for (const match of proseForCitations.matchAll(CITATION_MARKER_REGEX)) {
    const numbers = parseCitationMarkerList(match[1]);
    if (numbers.some((num) => Number.isSafeInteger(num) && num >= 1 && num <= chunkCount)) {
      return true;
    }
  }
  return false;
}

function hasAcronymEntity(text: string): boolean {
  for (const match of text.matchAll(ACRONYM_PATTERN)) {
    const token = match[0];
    if (IGNORED_PROSE_ACRONYMS.has(token)) continue;
    const afterMatch = text.slice(match.index + token.length);
    if (IGNORED_LEAD_IN_ACRONYMS.has(token) && /^\s*:/.test(afterMatch)) continue;
    return true;
  }
  return false;
}

function hasNamedEntity(text: string): boolean {
  if (hasAcronymEntity(text)) return true;

  const sentences = text.split(/(?<=[.!?]["'\u201d\u2019)\]]*)\s+|\n+/);
  for (const sentence of sentences) {
    const cleanSentence = sentence.trim();
    if (!cleanSentence) continue;

    for (const multiMatch of cleanSentence.matchAll(MULTI_WORD_PROPER_NOUN_PATTERN)) {
      const firstWord = multiMatch[0].split(/\s+/)[0];
      if (!COMMON_SENTENCE_STARTERS.has(firstWord)) {
        return true;
      }
    }

    const rawTokens = cleanSentence.split(/\s+/);
    let sentenceStart = true;
    for (const rawToken of rawTokens) {
      const stripped = rawToken.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
      const baseWord = stripped.replace(/(?:'s|\u2019s)$/u, "");
      const endsWithColon = /:$/.test(rawToken);
      if (!baseWord) {
        if (endsWithColon) sentenceStart = true;
        continue;
      }
      const skipAsStarter = sentenceStart;
      sentenceStart = endsWithColon;
      if (baseWord === "I") continue;
      if (PASCAL_CASE_NAME_PATTERN.test(baseWord)) {
        return true;
      }
      if (!skipAsStarter && TITLE_CASE_WORD_PATTERN.test(baseWord)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Determine whether prose expresses a factual claim (number, date/schedule, written quantity, or
 * named entity/acronym) rather than a structural lead-in or general conversational guidance.
 */
export function isFactClaim(proseText: string): boolean {
  const normalized = proseText
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ *\n+ */g, "\n")
    .trim();
  const trimmed = normalized.replace(LEADING_STRUCTURAL_LABEL_PATTERN, "").trim();
  if (!trimmed) {
    return false;
  }

  if (/\d/.test(trimmed)) return true;
  if (
    ENGLISH_MONTH_PATTERN.test(trimmed) ||
    CONTEXTUAL_MAY_PATTERN.test(trimmed) ||
    ENGLISH_WEEKDAY_PATTERN.test(trimmed) ||
    ENGLISH_SCHEDULE_PATTERN.test(trimmed) ||
    VIETNAMESE_CAPITALIZED_WEEKDAY_PATTERN.test(trimmed) ||
    VIETNAMESE_CONTEXTUAL_WEEKDAY_PATTERN.test(trimmed) ||
    VIETNAMESE_DATE_SCHEDULE_PATTERN.test(trimmed)
  ) {
    return true;
  }
  if (ENGLISH_QUANTITY_PATTERN.test(trimmed) || VIETNAMESE_QUANTITY_PATTERN.test(trimmed)) {
    return true;
  }
  return hasNamedEntity(trimmed);
}

function sliceNodeText(source: string, node: MdastNodeLike): string {
  const start = node.position?.start?.offset;
  const end = node.position?.end?.offset;
  if (typeof start !== "number" || typeof end !== "number" || end <= start) {
    return "";
  }
  return source.slice(start, end).trim();
}

/**
 * Split a Markdown answer into blocks (headings, code blocks, paragraphs, list items) and mark
 * fact-bearing prose blocks that lack a valid citation with `noSource: true` (#89).
 */
export function markUncitedFactBlocks(text: string, chunkCount: number): AnswerBlock[] {
  if (text.trim().length === 0) return [];

  const tree = fromMarkdown(text);
  const blocks: AnswerBlock[] = [];

  const visit = (node: MdastNodeLike, inListItem: boolean): void => {
    if (node.type === "heading" || node.type === "code") {
      const slice = sliceNodeText(text, node);
      if (slice) {
        blocks.push({ kind: node.type, text: slice, noSource: false });
      }
      return;
    }

    if (node.type === "list") {
      for (const child of childNodes(node)) {
        visit(child, inListItem);
      }
      return;
    }

    if (node.type === "listItem") {
      for (const child of childNodes(node)) {
        visit(child, true);
      }
      return;
    }

    if (node.type === "blockquote" || node.type === "root") {
      for (const child of childNodes(node)) {
        visit(child, inListItem);
      }
      return;
    }

    if (node.type === "paragraph") {
      const slice = sliceNodeText(text, node);
      if (!slice) return;
      const proseForCitations = extractParagraphProse(node, false);
      const proseForFacts = extractParagraphProse(node, true);
      const hasValidCitation = hasValidCitationMarker(proseForCitations, chunkCount);
      blocks.push({
        kind: inListItem ? "list_item" : "paragraph",
        text: slice,
        noSource: !hasValidCitation && isFactClaim(proseForFacts),
      });
    }
  };

  visit(tree, false);
  return blocks;
}
