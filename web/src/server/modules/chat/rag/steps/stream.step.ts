import "server-only";
import { chatStreamEventDtoSchema, type ChatStreamEventDto } from "@/contracts/chat.dto";
import { FALLBACK_REPLY } from "../../constants/chat.constants";
import { parseCitationMarkerList } from "../citations";
import type { RagContext, RagStep } from "../types";

const TRAILING_PUNCTUATION = /^[.,;:!?)\r\n]/;
const CITATION_INNER_CHAR = /[\d,\s]/;
const CITATION_LIST_PATTERN = /^\d+(?:\s*,\s*\d+)*$/;
const MAX_CITATION_INNER_LENGTH = 32;

/**
 * Strip surrounding quotes, trailing citation markers, and ending punctuation so fallback
 * detection matches `generate.step.ts` (`bareSentence`) identically.
 */
export function bareFallbackSentence(text: string): string {
  let current = text;
  let previous;
  do {
    previous = current;
    current = current
      .trim()
      .replace(/(\[\d+(?:\s*,\s*\d+)*\]\s*)+$/, "")
      .replace(/^["'\u201c\u201d\u2018\u2019`]+|["'\u201c\u201d\u2018\u2019`]+$/g, "")
      .replace(/[.!?\u2026]+$/, "");
  } while (current !== previous);
  return current;
}

const BARE_FALLBACK = bareFallbackSentence(FALLBACK_REPLY);

/**
 * Incremental citation and fallback gate for streaming chat responses (#405, PBI-028.1).
 *
 * Guarantees:
 * - Out-of-range citation numbers (outside `1..chunkCount`) never appear in any emitted delta:
 *   an open `[` followed by digits/commas/spaces is held back until `]` closes (plus 1 character
 *   when all numbers are invalid so whitespace before punctuation cleans up identically to
 *   `checkCitationsStep`).
 * - Inline code spans and fenced code blocks pass through untouched so array subscripts like
 *   `arr[9]` are preserved.
 * - The fallback reply (`FALLBACK_REPLY`) is held back while the stream prefix still matches it
 *   and suppressed completely on flush so a refusal is never streamed (#404 Rules).
 */
export class CitationStreamFilter {
  private checkingFallback = true;
  private fallbackBuf = "";
  private pending = "";
  private inFence: { char: "`" | "~"; length: number } | null = null;
  private inlineCodeTicks = 0;
  private atLineStart = true;

  /** Largest buffered holdback in characters observed during this stream (for diagnostics/tests). */
  maxHoldbackChars = 0;

  constructor(private readonly chunkCount: number) {}

  push(rawDelta: string): string {
    if (rawDelta.length === 0) return "";
    if (this.checkingFallback) {
      this.fallbackBuf += rawDelta;
      if (this.couldStillBeFallback(this.fallbackBuf)) {
        this.recordHoldback(this.fallbackBuf.length);
        return "";
      }
      this.checkingFallback = false;
      const buffered = this.fallbackBuf;
      this.fallbackBuf = "";
      return this.processPending(buffered, false);
    }
    return this.processPending(rawDelta, false);
  }

  flush(): string {
    if (this.checkingFallback) {
      this.checkingFallback = false;
      const buffered = this.fallbackBuf;
      this.fallbackBuf = "";
      if (bareFallbackSentence(buffered) === BARE_FALLBACK) {
        return "";
      }
      return this.processPending(buffered, true);
    }
    return this.processPending("", true);
  }

  private recordHoldback(length: number): void {
    if (length > this.maxHoldbackChars) {
      this.maxHoldbackChars = length;
    }
  }

  private couldStillBeFallback(raw: string): boolean {
    const cleaned = raw.replace(/^[\s"'\u201c\u201d\u2018\u2019`]+/, "");
    if (cleaned.length === 0) return true;
    if (BARE_FALLBACK.startsWith(cleaned)) return true;
    if (cleaned.startsWith(BARE_FALLBACK)) {
      const rest = cleaned.slice(BARE_FALLBACK.length);
      return /^[.!?\u2026"'\u201c\u201d\u2018\u2019`\s[\d,\]]*$/.test(rest);
    }
    return false;
  }

  private processPending(incoming: string, isFlush: boolean): string {
    this.pending += incoming;
    let out = "";
    let i = 0;

    const emit = (slice: string) => {
      if (slice.length === 0) return;
      out += slice;
      this.atLineStart = slice.endsWith("\n");
    };

    while (i < this.pending.length) {
      // 1. Inside fenced code block: pass through until a closing fence line appears.
      if (this.inFence) {
        const nl = this.pending.indexOf("\n", i);
        if (nl === -1) {
          if (!isFlush) break;
          const line = this.pending.slice(i);
          emit(line);
          i = this.pending.length;
          if (this.isClosingFence(line, this.inFence)) {
            this.inFence = null;
          }
          break;
        }
        const line = this.pending.slice(i, nl + 1);
        emit(line);
        i = nl + 1;
        if (this.isClosingFence(line, this.inFence)) {
          this.inFence = null;
        }
        continue;
      }

      // 2. Inside inline code span: emit verbatim until a matching backtick run closes it.
      if (this.inlineCodeTicks > 0) {
        const ch = this.pending[i];
        if (ch === "`") {
          let end = i;
          while (end < this.pending.length && this.pending[end] === "`") end += 1;
          if (end === this.pending.length && !isFlush) break;
          const runLen = end - i;
          emit(this.pending.slice(i, end));
          i = end;
          if (runLen === this.inlineCodeTicks) {
            this.inlineCodeTicks = 0;
          }
          continue;
        }
        const nextTick = this.pending.indexOf("`", i);
        const stop = nextTick === -1 ? this.pending.length : nextTick;
        emit(this.pending.slice(i, stop));
        i = stop;
        continue;
      }

      // 3. Outside code: check for fenced code block start at beginning of line.
      if (this.atLineStart) {
        let lead = i;
        while (lead < this.pending.length && lead - i < 3 && this.pending[lead] === " ") {
          lead += 1;
        }
        if (lead === this.pending.length && !isFlush) break;
        const fenceChar = this.pending[lead];
        if (fenceChar === "`" || fenceChar === "~") {
          let end = lead;
          while (end < this.pending.length && this.pending[end] === fenceChar) end += 1;
          if (end === this.pending.length && !isFlush) break;
          const runLen = end - lead;
          if (runLen >= 3) {
            const nl = this.pending.indexOf("\n", end);
            if (nl === -1 && !isFlush) break;
            const lineEnd = nl === -1 ? this.pending.length : nl + 1;
            const info = this.pending.slice(end, nl === -1 ? this.pending.length : nl);
            // CommonMark: backtick fence info strings cannot contain backticks.
            if (fenceChar === "~" || !info.includes("`")) {
              this.inFence = { char: fenceChar, length: runLen };
              emit(this.pending.slice(i, lineEnd));
              i = lineEnd;
              continue;
            }
          }
        }
      }

      const ch = this.pending[i];

      // 4. Inline code opening backticks.
      if (ch === "`") {
        let end = i;
        while (end < this.pending.length && this.pending[end] === "`") end += 1;
        if (end === this.pending.length && !isFlush) break;
        const runLen = end - i;
        this.inlineCodeTicks = runLen;
        emit(this.pending.slice(i, end));
        i = end;
        continue;
      }

      // 5. Horizontal whitespace: hold back at tail in case the next delta starts with `[n]`.
      let wsEnd = i;
      if (ch === " " || ch === "\t") {
        while (
          wsEnd < this.pending.length &&
          (this.pending[wsEnd] === " " || this.pending[wsEnd] === "\t")
        ) {
          wsEnd += 1;
        }
        if (wsEnd === this.pending.length) {
          if (!isFlush) break;
          emit(this.pending.slice(i, wsEnd));
          i = wsEnd;
          continue;
        }
        if (this.pending[wsEnd] !== "[") {
          emit(this.pending.slice(i, wsEnd));
          i = wsEnd;
          continue;
        }
      }

      // 6. Potential citation marker starting at `bracketStart` (with optional `leadingWs`).
      if (this.pending[wsEnd] === "[") {
        const leadingWs = this.pending.slice(i, wsEnd);
        const bracketStart = wsEnd;
        let scan = bracketStart + 1;
        let closed = false;
        let nonCitation = false;

        while (scan < this.pending.length) {
          const c = this.pending[scan];
          if (c === "]") {
            closed = true;
            break;
          }
          if (
            !CITATION_INNER_CHAR.test(c) ||
            scan - bracketStart - 1 >= MAX_CITATION_INNER_LENGTH
          ) {
            nonCitation = true;
            break;
          }
          scan += 1;
        }

        if (!closed && !nonCitation) {
          if (!isFlush) break;
          emit(this.pending.slice(i));
          i = this.pending.length;
          break;
        }

        if (nonCitation) {
          emit(`${leadingWs}[`);
          i = bracketStart + 1;
          continue;
        }

        // `closed` is true and `this.pending[scan] === "]"`.
        const inner = this.pending.slice(bracketStart + 1, scan).trim();
        if (!CITATION_LIST_PATTERN.test(inner)) {
          emit(this.pending.slice(i, scan + 1));
          i = scan + 1;
          continue;
        }

        const numbers = parseCitationMarkerList(inner);
        const valid = numbers.filter(
          (num) => Number.isSafeInteger(num) && num >= 1 && num <= this.chunkCount,
        );

        if (valid.length === numbers.length) {
          emit(this.pending.slice(i, scan + 1));
          i = scan + 1;
          continue;
        }

        if (valid.length > 0) {
          emit(`${leadingWs}[${valid.join(", ")}]`);
          i = scan + 1;
          continue;
        }

        // All numbers in this bracket are invalid: wait for 1 lookahead character (or flush) so
        // whitespace before punctuation or double spaces collapse identically to checkCitationsStep.
        const afterClose = scan + 1;
        if (afterClose === this.pending.length && !isFlush) {
          break;
        }

        const nextChar = this.pending[afterClose];
        if (nextChar === undefined || TRAILING_PUNCTUATION.test(nextChar)) {
          i = afterClose;
          continue;
        }
        if (leadingWs.length > 0 && (nextChar === " " || nextChar === "\t")) {
          i = afterClose;
          continue;
        }
        if (this.atLineStart && leadingWs.length === 0 && (nextChar === " " || nextChar === "\t")) {
          let skip = afterClose;
          while (
            skip < this.pending.length &&
            (this.pending[skip] === " " || this.pending[skip] === "\t")
          ) {
            skip += 1;
          }
          i = skip;
          continue;
        }
        emit(leadingWs);
        i = afterClose;
        continue;
      }

      // 7. Ordinary character: emit up to the next special character (`[`, `` ` ``, space/tab, newline).
      let next = i + 1;
      while (next < this.pending.length) {
        const c = this.pending[next];
        if (c === "[" || c === "`" || c === " " || c === "\t" || c === "\n") break;
        next += 1;
      }
      if (ch === "\n") {
        emit("\n");
        i += 1;
      } else {
        emit(this.pending.slice(i, next));
        i = next;
      }
    }

    this.pending = this.pending.slice(i);
    if (!isFlush) {
      this.recordHoldback(this.pending.length);
    }
    return out;
  }

  private isClosingFence(line: string, fence: { char: "`" | "~"; length: number }): boolean {
    const trimmedEnd = line.replace(/\r?\n$/, "");
    const match = /^( {0,3})(`{3,}|~{3,})[ \t]*$/.exec(trimmedEnd);
    return match !== null && match[2][0] === fence.char && match[2].length >= fence.length;
  }
}

/** Validate and encode one `application/x-ndjson` stream event line (`docs/ENDPOINTS.md`). */
export function formatNdjsonEvent(event: ChatStreamEventDto): string {
  return `${JSON.stringify(chatStreamEventDtoSchema.parse(event))}\n`;
}

/**
 * Streaming step marker in the Appendix G pipeline (#405, PBI-028.1).
 * Safe deltas are emitted during `generate` through `CitationStreamFilter`, `checkCitationsStep`
 * validates the full text, and the controller emits the final `done` event after `saveTurn`.
 */
export const streamStep: RagStep = {
  name: "stream",
  async run(ctx: RagContext): Promise<RagContext> {
    return ctx;
  },
};
