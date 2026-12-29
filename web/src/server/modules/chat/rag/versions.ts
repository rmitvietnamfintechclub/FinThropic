import "server-only";
import { foldToAscii } from "./language";
import type { RagContext } from "./types";

// Which versions of a document a question may use (PBI-022.4, #135, ADR 0045).

/** A year from 2000 to 2049 on its own: not part of an amount ("2,000,000") or a longer number. */
const YEAR = /(?<![\d.,])20[0-4]\d(?!\d|[.,]\d)/;

/** Words that name an older version. Plain "before" is left out: "a week before the event" is common. */
const OLDER_EN =
  /\b(?:old|older|previous|earlier|past|former) (?:versions?|editions?|rules?|regulations?|guidelines?|polic(?:y|ies)|handbooks?|documents?)\b|\blast year\b/;
/** The same in Vietnamese, accents removed. "cu the" is "cụ thể" (specific), not "cũ" (old). */
const OLDER_VI =
  /\b(?:ban|quy dinh|quy che|noi quy|huong dan|so tay|tai lieu) cu\b(?! the\b)|\btruoc (?:day|kia)\b|\bnam (?:ngoai|truoc)\b/;

function namesOlderVersion(text: string): boolean {
  const folded = foldToAscii(text);
  return YEAR.test(folded) || OLDER_EN.test(folded) || OLDER_VI.test(folded);
}

/**
 * True when the question, or the member's question just before it (a follow-up such as "and how
 * much?"), names a year or an older version. Otherwise only current versions are searched.
 */
export function wantsOlderVersions(ctx: Pick<RagContext, "question" | "history">): boolean {
  const previous = ctx.history.filter((turn) => turn.role === "user").at(-1)?.text ?? "";
  return namesOlderVersion(ctx.question) || namesOlderVersion(previous);
}
