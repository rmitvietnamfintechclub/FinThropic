import "server-only";
import { FALLBACK_REPLY, FALLBACK_REPLY_VI } from "../constants/chat.constants";
import { CITATION_MARKER_REGEX } from "./citations";

export type QuestionLanguage = "vi" | "en";

/**
 * Distinctively Vietnamese characters that do not appear in standard English prose:
 * ă, â, đ, ê, ô, ơ, ư and vowels carrying hook-above, tilde, dot-below, or stacked diacritics.
 */
const DISTINCTIVE_VI_CHAR = /[ăâđêôơưảãạằắẳẵặầấẩẫậẻẽẹềếểễệỉĩịỏõọồốổỗộờớởỡợủũụừứửữựỳýỷỹỵ]/iu;

/** Simple acute/grave vowels that appear in Vietnamese and occasionally in English loanwords. */
const SIMPLE_ACCENT_CHAR = /[àáèéìíòóùúỳý]/iu;

/** Unambiguously Vietnamese words (diacritic-folded) that are not standard English words. */
const STRONG_VI_WORDS = new Set([
  "ae",
  "bao",
  "bi",
  "biet",
  "bn",
  "cai",
  "cao",
  "chao",
  "chinh",
  "cho",
  "chon",
  "chu",
  "chua",
  "chung",
  "clb",
  "cua",
  "cung",
  "dang",
  "dangky",
  "dau",
  "dc",
  "de",
  "dieu",
  "dinh",
  "dong",
  "dua",
  "dung",
  "duoc",
  "duoi",
  "duyet",
  "ghi",
  "gi",
  "gio",
  "giu",
  "giua",
  "hieu",
  "hoa",
  "hoac",
  "hoan",
  "hoat",
  "hoc",
  "hoi",
  "hom",
  "hong",
  "khg",
  "khi",
  "khoan",
  "khong",
  "kia",
  "kieu",
  "kinh",
  "ko",
  "lai",
  "lam",
  "lau",
  "lich",
  "lien",
  "lieu",
  "ma",
  "mien",
  "mik",
  "minh",
  "mk",
  "moi",
  "mua",
  "muc",
  "muon",
  "nao",
  "nay",
  "nen",
  "neu",
  "ngan",
  "ngay",
  "ngoai",
  "nguoi",
  "nha",
  "nhat",
  "nhe",
  "nhi",
  "nhiem",
  "nhieu",
  "nhom",
  "nhu",
  "nhung",
  "nop",
  "phai",
  "phat",
  "phong",
  "phut",
  "qua",
  "quan",
  "quy",
  "quyen",
  "rat",
  "roi",
  "sach",
  "sao",
  "sau",
  "sinh",
  "tai",
  "tham",
  "thang",
  "thanh",
  "thi",
  "thich",
  "thu",
  "tien",
  "tieu",
  "toi",
  "tra",
  "tre",
  "tren",
  "trinh",
  "trong",
  "truoc",
  "truong",
  "tuan",
  "vao",
  "vay",
  "vien",
  "vo",
  "voi",
  "vu",
  "xin",
  "xong",
  "xuong",
]);

/** Common short Vietnamese words and teencode tokens that can occasionally overlap with English. */
const WEAK_VI_WORDS = new Set([
  "anh",
  "ban",
  "chi",
  "co",
  "da",
  "den",
  "di",
  "don",
  "du",
  "e",
  "em",
  "gui",
  "h",
  "hay",
  "hop",
  "j",
  "k",
  "ky",
  "la",
  "nam",
  "ng",
  "o",
  "phi",
  "r",
  "ra",
  "se",
  "sk",
  "su",
  "t",
  "tl",
  "tu",
  "v",
  "ve",
  "vi",
  "vt",
  "z",
]);

/** Two-word diacriticless Vietnamese phrases that do not occur in English. */
const VI_BIGRAMS = new Set([
  "bao gio",
  "bao h",
  "bao nhieu",
  "bn tien",
  "cai gi",
  "cho e",
  "cho em",
  "cho minh",
  "co duoc",
  "co gi",
  "co j",
  "co phai",
  "cua clb",
  "cua e",
  "cua em",
  "cua minh",
  "dang ky",
  "dc hong",
  "dc k",
  "dong tien",
  "duoc k",
  "duoc khong",
  "hoa don",
  "hoi vien",
  "hom nao",
  "khi nao",
  "khong biet",
  "kinh phi",
  "ko biet",
  "la gi",
  "lien quan",
  "may h",
  "mua do",
  "nam nay",
  "ngan sach",
  "nhu nao",
  "nhu the",
  "o dau",
  "phi tham",
  "su kien",
  "tai lieu",
  "tham du",
  "thanh vien",
  "the nao",
  "thu may",
  "tra tien",
  "tre nhat",
  "xin lai",
]);

/** High-frequency English words that do not occur as Vietnamese words. */
const STRONG_EN_WORDS = new Set([
  "about",
  "above",
  "after",
  "approval",
  "are",
  "before",
  "below",
  "between",
  "budget",
  "club",
  "could",
  "did",
  "do",
  "document",
  "documents",
  "does",
  "during",
  "each",
  "event",
  "events",
  "every",
  "fee",
  "for",
  "from",
  "had",
  "has",
  "have",
  "how",
  "is",
  "join",
  "many",
  "membership",
  "much",
  "need",
  "our",
  "please",
  "policy",
  "purchase",
  "semester",
  "should",
  "that",
  "the",
  "their",
  "there",
  "these",
  "this",
  "those",
  "was",
  "were",
  "what",
  "when",
  "where",
  "which",
  "who",
  "whom",
  "whose",
  "why",
  "will",
  "with",
  "would",
  "your",
]);

/** Lower case without accents, so "Quy định cũ" and "quy dinh cu" read the same. */
export function foldToAscii(value: string): string {
  return value
    .normalize("NFD")
    .replaceAll(/[\u0300-\u036f]/g, "")
    .replaceAll(/[đĐ]/g, "d")
    .toLowerCase();
}

/**
 * Pure language detector for member questions (#424, PBI-054).
 * Returns `"vi"` when the question has Vietnamese letters with tone marks or common Vietnamese
 * words/teencode written without tone marks, and `"en"` otherwise.
 */
export function questionLanguage(question: string): QuestionLanguage {
  const nfc = question.normalize("NFC");
  if (DISTINCTIVE_VI_CHAR.test(nfc)) {
    return "vi";
  }

  // Simple acute/grave vowels (e.g. "có", "là", "phí", "tiền") count as Vietnamese when the
  // folded word belongs to our Vietnamese lexicon, avoiding false positives on English loanwords
  // such as "café" or "résumé".
  if (SIMPLE_ACCENT_CHAR.test(nfc)) {
    const rawWords = nfc.match(/\p{L}+/gu) ?? [];
    for (const raw of rawWords) {
      if (!SIMPLE_ACCENT_CHAR.test(raw)) continue;
      const folded = foldToAscii(raw);
      if (STRONG_VI_WORDS.has(folded) || WEAK_VI_WORDS.has(folded)) {
        return "vi";
      }
    }
  }

  const tokens = foldToAscii(nfc).match(/[a-z]+/g) ?? [];
  if (tokens.length === 0) {
    return "en";
  }

  let strongVi = 0;
  let weakVi = 0;
  let strongEn = 0;
  for (const token of tokens) {
    if (STRONG_VI_WORDS.has(token)) {
      strongVi += 1;
    } else if (WEAK_VI_WORDS.has(token)) {
      weakVi += 1;
    } else if (STRONG_EN_WORDS.has(token)) {
      strongEn += 1;
    }
  }

  let bigramHits = 0;
  for (let i = 0; i < tokens.length - 1; i++) {
    if (VI_BIGRAMS.has(`${tokens[i]} ${tokens[i + 1]}`)) {
      bigramHits += 1;
    }
  }

  if (strongEn > strongVi + bigramHits) {
    return "en";
  }
  if (strongVi >= 2 || bigramHits >= 1 || (strongVi >= 1 && weakVi >= 1)) {
    return "vi";
  }
  return "en";
}

/** Vietnamese typed without tone marks. Its embedding is weaker, so the search should not rely on it alone. */
export function isUnmarkedVietnamese(question: string): boolean {
  return questionLanguage(question) === "vi" && !/[^\p{ASCII}]/u.test(question.normalize("NFC"));
}

/** Pick the canned fallback sentence matching the detected question language (#424). */
export function fallbackReplyFor(language: QuestionLanguage): string {
  return language === "vi" ? FALLBACK_REPLY_VI : FALLBACK_REPLY;
}

/** True when `text` is an exact match for either the English or Vietnamese fallback sentence. */
export function isFallbackReplyText(text: string): boolean {
  return text === FALLBACK_REPLY || text === FALLBACK_REPLY_VI;
}

const MIN_WORDS_FOR_SHARE = 20;
const VIETNAMESE_WORD_SHARE = 0.3;

/**
 * Detect the prose language of an answer for evaluation (#424).
 * Strips citation markers and optional quoted document names so an English answer citing a
 * Vietnamese file name (or vice versa) is classified by its own prose.
 */
export function detectAnswerLanguage(
  answer: string,
  documentNames?: readonly string[],
): QuestionLanguage {
  if (answer === FALLBACK_REPLY_VI) return "vi";
  if (answer === FALLBACK_REPLY) return "en";

  let cleaned = answer.replaceAll(CITATION_MARKER_REGEX, " ");
  if (documentNames && documentNames.length > 0) {
    const ordered = [...new Set(documentNames)].sort((a, b) => b.length - a.length);
    for (const name of ordered) {
      if (name.trim().length > 0) {
        cleaned = cleaned.replaceAll(name, " ");
      }
    }
  }
  // A Vietnamese answer has tone marks in most words. An English one may still quote an address or a
  // company name, so a few marked words do not decide it.
  const words = cleaned.normalize("NFC").match(/\p{L}+/gu) ?? [];
  const marked = words.filter((word) => /[^a-z]/i.test(word)).length;
  if (words.length >= MIN_WORDS_FOR_SHARE) {
    return marked / words.length >= VIETNAMESE_WORD_SHARE ? "vi" : "en";
  }
  return questionLanguage(cleaned);
}
