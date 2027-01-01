import "server-only";
import type { LanguageModel } from "@/server/ai/ports";
import { fallbackReplyFor, questionLanguage } from "@/server/modules/chat";
import { foldDiacritics } from "./text";

function unescapePassageMarkup(value: string): string {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&gt;", ">")
    .replaceAll("&lt;", "<")
    .replaceAll("&amp;", "&");
}

function queryTerms(text: string): Set<string> {
  return new Set(foldDiacritics(text).match(/[\p{L}\p{N}]+/gu) ?? []);
}

/**
 * Deterministic zero-cost LanguageModel for `--mode fake` and pipeline tests: selects the best
 * retrieved passage from `buildPrompt()` and quotes its core text with `[n]` so citations and
 * end-to-end eval runs can be verified offline without API calls.
 */
export const extractiveFakeLanguageModel: LanguageModel = {
  async generate({ prompt }) {
    const questionMatch = /<question>([\s\S]*)<\/question>/.exec(prompt);
    const questionText = unescapePassageMarkup(questionMatch?.[1] ?? "");
    const passageMatches = [
      ...prompt.matchAll(/<passage number="(\d+)"[^>]*>\n([\s\S]*?)\n<\/passage>/g),
    ];
    if (passageMatches.length === 0) {
      return { text: fallbackReplyFor(questionLanguage(questionText)), tokens: 10 };
    }
    const qTerms = queryTerms(questionText);

    let chosen = {
      number: passageMatches[0][1],
      body: unescapePassageMarkup(passageMatches[0][2]),
      overlap: -1,
    };
    for (const match of passageMatches) {
      const body = unescapePassageMarkup(match[2]);
      const pTerms = queryTerms(body);
      let overlap = 0;
      for (const term of qTerms) {
        if (pTerms.has(term)) overlap += 1;
      }
      if (overlap > chosen.overlap) {
        chosen = { number: match[1], body, overlap };
      }
    }
    const cleaned = chosen.body.replace(/\s+/g, " ").trim();
    return { text: `${cleaned} [${chosen.number}]`, tokens: 20 };
  },
};
