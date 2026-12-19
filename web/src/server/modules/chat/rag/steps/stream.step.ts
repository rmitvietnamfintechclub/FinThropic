import "server-only";
import { chatStreamEventDtoSchema, type ChatStreamEventDto } from "@/contracts/chat.dto";
import { FALLBACK_REPLIES } from "../../constants/chat.constants";
import {
  CitationNumbering,
  mapMarkerNumbers,
  parseCitationMarkerList,
  type CitationChunkInput,
} from "../citations";
import type { RagContext, RagStep } from "../types";

const TRAILING_PUNCTUATION = /^[.,;:!?)\r\n]/;
const CITATION_INNER_CHAR = /[\d,\s]/;
const CITATION_LIST_PATTERN = /^\d+(?:\s*,\s*\d+)*$/;
const BLANK_LINE_PATTERN = /\r?\n[ \t]*\r?\n/;
const MAX_CITATION_INNER_LENGTH = 128;

/**
 * Strip surrounding quotes, trailing citation markers, and ending punctuation so fallback
 * detection matches `generate.step.ts` identically across English and Vietnamese fallbacks.
 */
export function bareFallbackSentence(text: string): string {
  let current = text.normalize("NFC");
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

const BARE_FALLBACKS = FALLBACK_REPLIES.map(bareFallbackSentence);
const BARE_FALLBACKS_NFD = BARE_FALLBACKS.map((sentence) => sentence.normalize("NFD"));

/**
 * Incremental citation and fallback gate for streaming chat responses (#405, PBI-028.1).
 *
 * Guarantees:
 * - Out-of-range citation numbers (outside `1..chunkCount`) never appear in any emitted delta:
 *   an open `[` followed by digits/commas/spaces is held back until `]` closes (plus 1 character
 *   so Markdown links `[7](url)` stay untouched and whitespace before punctuation cleans up
 *   identically to `checkCitationsStep`).
 * - Valid citations merge by document section and renumber causally 1..k in order of first
 *   appearance, deduping comma lists and contiguous bracket runs, so streamed text matches
 *   `checkCitationsStep.answer` char-by-char (#457).
 * - Closed inline code spans and fenced code blocks pass through untouched so array subscripts like
 *   `arr[9]` are preserved, while unclosed backticks fall back to prose filtering so invalid
 *   citations after a stray backtick still never stream.
 * - Both English and Vietnamese fallback replies (`FALLBACK_REPLIES`) are held back while the
 *   stream prefix still matches either sentence and suppressed completely on flush (#404 Rules).
 */
export class CitationStreamFilter {
  private checkingFallback = true;
  private fallbackBuf = "";
  private pending = "";
  private inFence: { char: "`" | "~"; length: number } | null = null;
  private atLineStart = true;
  private skipLineStartSpaces = false;
  private readonly numbering: CitationNumbering;
  private citationRunSeen: Set<number> | null = null;

  /** Largest buffered holdback in characters observed during this stream (for diagnostics/tests). */
  maxHoldbackChars = 0;

  constructor(chunksOrCount: number | readonly CitationChunkInput[]) {
    this.numbering = new CitationNumbering(chunksOrCount);
  }

  private resetCitationRun(): void {
    this.citationRunSeen = null;
  }

  private mapMarker(numbers: readonly number[]): number[] {
    if (this.citationRunSeen === null) {
      this.citationRunSeen = new Set<number>();
    }
    return mapMarkerNumbers(this.numbering, numbers, this.citationRunSeen);
  }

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
      if (BARE_FALLBACKS.includes(bareFallbackSentence(buffered))) {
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
    // Compare in NFD so a combining accent arriving in the next chunk (e.g. "Mi" + "\u0300")
    // still matches the prefix of "Mình..." without prematurely releasing the fallback buffer.
    const cleaned = raw.normalize("NFD").replace(/^[\s"'\u201c\u201d\u2018\u2019`]+/, "");
    if (cleaned.length === 0) return true;
    for (const bare of BARE_FALLBACKS_NFD) {
      if (bare.startsWith(cleaned)) return true;
      if (cleaned.startsWith(bare)) {
        const rest = cleaned.slice(bare.length);
        if (/^[.!?\u2026"'\u201c\u201d\u2018\u2019`\s[\d,\]]*$/.test(rest)) {
          return true;
        }
      }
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
      if (this.skipLineStartSpaces) {
        const skipStart = i;
        while (i < this.pending.length && (this.pending[i] === " " || this.pending[i] === "\t")) {
          i += 1;
        }
        if (i > skipStart) {
          this.resetCitationRun();
        }
        if (i === this.pending.length) break;
        this.skipLineStartSpaces = false;
      }

      // 1. Inside fenced code block: pass through until a closing fence line appears.
      if (this.inFence) {
        this.resetCitationRun();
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

      // 2. Outside code: check for fenced code block start at beginning of line.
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
              this.resetCitationRun();
              this.inFence = { char: fenceChar, length: runLen };
              emit(this.pending.slice(i, lineEnd));
              i = lineEnd;
              continue;
            }
          }
        }
      }

      const ch = this.pending[i];

      // 3. Potential inline code span: confirm a matching closing backtick run before a blank line
      //    so closed `arr[9]` spans stay intact while an unclosed stray backtick stays prose.
      if (ch === "`") {
        this.resetCitationRun();
        let openEnd = i;
        while (openEnd < this.pending.length && this.pending[openEnd] === "`") openEnd += 1;
        if (openEnd === this.pending.length && !isFlush) break;
        const openLen = openEnd - i;

        const tail = this.pending.slice(openEnd);
        const blankMatch = BLANK_LINE_PATTERN.exec(tail);
        const searchLimit = blankMatch ? openEnd + blankMatch.index : this.pending.length;

        let closeEnd = -1;
        let needMoreForCloseRun = false;
        let scan = openEnd;
        while (scan < searchLimit) {
          if (this.pending[scan] === "`") {
            let runEnd = scan;
            while (runEnd < this.pending.length && this.pending[runEnd] === "`") runEnd += 1;
            if (runEnd === this.pending.length && !isFlush) {
              needMoreForCloseRun = true;
              break;
            }
            if (runEnd - scan === openLen) {
              closeEnd = runEnd;
              break;
            }
            scan = runEnd;
            continue;
          }
          scan += 1;
        }

        if (closeEnd !== -1) {
          emit(this.pending.slice(i, closeEnd));
          i = closeEnd;
          continue;
        }
        if (needMoreForCloseRun) break;
        if (blankMatch || isFlush) {
          // Unclosed backtick run: literal prose text, never an inline code span.
          emit(this.pending.slice(i, openEnd));
          i = openEnd;
          continue;
        }
        break;
      }

      // 4. Horizontal whitespace: hold back at tail in case the next delta starts with `[n]`.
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
          this.resetCitationRun();
          emit(this.pending.slice(i, wsEnd));
          i = wsEnd;
          continue;
        }
        if (this.pending[wsEnd] !== "[") {
          this.resetCitationRun();
          emit(this.pending.slice(i, wsEnd));
          i = wsEnd;
          continue;
        }
      }

      // 5. Potential citation marker starting at `bracketStart` (with optional `leadingWs`).
      if (this.pending[wsEnd] === "[") {
        const leadingWs = this.pending.slice(i, wsEnd);
        const bracketStart = wsEnd;
        if (leadingWs.length > 0) {
          this.resetCitationRun();
        }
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
          this.resetCitationRun();
          emit(this.pending.slice(i));
          i = this.pending.length;
          break;
        }

        if (nonCitation) {
          this.resetCitationRun();
          emit(`${leadingWs}[`);
          i = bracketStart + 1;
          continue;
        }

        // `closed` is true and `this.pending[scan] === "]"`.
        const inner = this.pending.slice(bracketStart + 1, scan);
        if (!CITATION_LIST_PATTERN.test(inner)) {
          this.resetCitationRun();
          emit(this.pending.slice(i, scan + 1));
          i = scan + 1;
          continue;
        }

        const numbers = parseCitationMarkerList(inner);
        const valid = numbers.filter((num) => this.numbering.isValid(num));

        // Wait for 1 lookahead character (or flush) before assigning a source number so Markdown
        // links `[2](url)` stay untouched and never consume a sequential source number (#457).
        const afterClose = scan + 1;
        if (afterClose === this.pending.length && !isFlush) {
          break;
        }

        const nextChar = this.pending[afterClose];
        if (nextChar === "(") {
          this.resetCitationRun();
          emit(this.pending.slice(i, afterClose));
          i = afterClose;
          continue;
        }

        if (valid.length > 0) {
          const mapped = this.mapMarker(valid);
          if (mapped.length > 0) {
            emit(`${leadingWs}[${mapped.join(", ")}]`);
          }
          i = afterClose;
          continue;
        }

        // Consecutive invalid brackets like `"Hello [7][8]."`: splice out `[7]` and re-evaluate
        // `leadingWs` against `[8]` so trailing punctuation or spaces still collapse cleanly.
        if (nextChar === "[") {
          this.pending = this.pending.slice(0, bracketStart) + this.pending.slice(afterClose);
          continue;
        }

        if (nextChar === undefined || TRAILING_PUNCTUATION.test(nextChar)) {
          i = afterClose;
          continue;
        }
        if (leadingWs.length > 0 && (nextChar === " " || nextChar === "\t")) {
          i = afterClose;
          continue;
        }
        if (this.atLineStart && leadingWs.length === 0 && (nextChar === " " || nextChar === "\t")) {
          this.skipLineStartSpaces = true;
          i = afterClose;
          continue;
        }
        emit(leadingWs);
        i = afterClose;
        continue;
      }

      // 6. Ordinary character: emit up to the next special character (`[`, `` ` ``, space/tab, newline).
      this.resetCitationRun();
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
