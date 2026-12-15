import "server-only";
import { CITATION_MARKER_REGEX, parseCitationMarkerList, parseGfmMarkdown } from "./citations";
import type { AnswerBlock } from "./types";

interface MdastNodeLike {
  type: string;
  value?: unknown;
  url?: unknown;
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

function extractInlineProse(node: MdastNodeLike, includeLinkText: boolean): string {
  if (node.type === "text") {
    return typeof node.value === "string" ? node.value : "";
  }
  if (node.type === "break") {
    return "\n";
  }
  if (node.type === "inlineCode" || node.type === "image" || node.type === "html") {
    return " ";
  }
  if (node.type === "link") {
    if (!includeLinkText) return " ";
    const inner = childNodes(node)
      .map((child) => extractInlineProse(child, true))
      .join("");
    if (typeof node.url === "string" && inner.trim() === node.url) {
      return " ";
    }
    return inner;
  }
  return childNodes(node)
    .map((child) => extractInlineProse(child, includeLinkText))
    .join("");
}

function extractTableRowProse(row: MdastNodeLike, includeLinkText: boolean): string {
  return childNodes(row)
    .filter((child) => child.type === "tableCell")
    .map((cell) => extractInlineProse(cell, includeLinkText).trim())
    .filter((cellText) => cellText.length > 0)
    .join("\n");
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
 * Split a Markdown answer into blocks (headings, code blocks, paragraphs, list items, and GFM table
 * headers/rows) and mark fact-bearing prose blocks that lack a valid citation with `noSource: true`
 * (#89).
 */
export function markUncitedFactBlocks(text: string, chunkCount: number): AnswerBlock[] {
  if (text.trim().length === 0) return [];

  const tree = parseGfmMarkdown(text);
  const blocks: AnswerBlock[] = [];

  const visit = (node: MdastNodeLike, inListItem: boolean): void => {
    if (node.type === "heading" || node.type === "code") {
      const slice = sliceNodeText(text, node);
      if (slice) {
        blocks.push({ kind: node.type, text: slice, noSource: false });
      }
      return;
    }

    if (node.type === "table") {
      const rows = childNodes(node).filter((child) => child.type === "tableRow");
      for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
        const row = rows[rowIndex];
        const slice = sliceNodeText(text, row);
        if (!slice) continue;
        if (rowIndex === 0) {
          blocks.push({ kind: "table_header", text: slice, noSource: false });
          continue;
        }
        const proseForCitations = extractTableRowProse(row, false);
        const proseForFacts = extractTableRowProse(row, true);
        const hasValidCitation = hasValidCitationMarker(proseForCitations, chunkCount);
        blocks.push({
          kind: "table_row",
          text: slice,
          noSource: !hasValidCitation && isFactClaim(proseForFacts),
        });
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
      const proseForCitations = extractInlineProse(node, false);
      const proseForFacts = extractInlineProse(node, true);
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
