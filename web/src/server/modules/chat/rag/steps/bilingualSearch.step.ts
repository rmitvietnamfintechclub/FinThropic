import "server-only";
import type { Embedder, LanguageModel } from "@/server/ai/ports";
import type { BilingualSearchRepository } from "@/server/modules/documents";
import { logger } from "@/server/utils/logger";
import {
  KEYWORD_SEARCH_LIMIT,
  MERGED_CONTEXT_LIMIT,
  REWRITE_TIMEOUT_MS,
  SELECTIVE_REWRITE_COSINE,
  VECTOR_SEARCH_LIMIT,
} from "../../constants/chat.constants";
import { fuseSearch, parseExpansion, SEARCH_PROMPT } from "../bilingual";
import { questionLanguage } from "../language";
import type { RagContext, RagStep } from "../types";
import { buildRewritePrompt, withTimeout } from "./rewriteFollowUp.step";

export interface BilingualDeps {
  embedder: Embedder;
  expansionEmbedder?: Embedder;
  rewriter: LanguageModel;
  repository: (ctx: RagContext) => BilingualSearchRepository;
  translate: (text: string) => Promise<string>;
  timeoutMs?: number;
  candidateLimit?: number;
}

async function expand(ctx: RagContext, previous: string, deps: BilingualDeps) {
  try {
    const prompt = buildRewritePrompt(
      ctx.question,
      previous ? [{ role: "user", text: previous }] : [],
    );
    const result = await withTimeout(
      deps.rewriter.generate({ system: SEARCH_PROMPT, prompt }),
      deps.timeoutMs ?? REWRITE_TIMEOUT_MS,
    );
    if (result.kind === "ok")
      return parseExpansion(result.value.text, previous + " " + ctx.question);
  } catch {
    // A rejected optional rewrite never replaces the original question.
  }
  return null;
}

export function createBilingualSearchStep(deps: BilingualDeps): RagStep {
  return {
    name: "bilingualSearch",
    async run(ctx) {
      const repo = deps.repository(ctx);
      const previous =
        ctx.history
          .filter((t) => t.role === "user")
          .at(-1)
          ?.text.trim() ?? "";
      const raw = ctx.question;
      const search = async (query: string, embedder = deps.embedder) => {
        const [embedding] = await embedder.embed([query], "query");
        ctx.signal?.throwIfAborted();
        if (!embedding) throw new Error("Missing search embedding");
        return repo.searchVector(embedding, VECTOR_SEARCH_LIMIT);
      };
      const pending = search(raw);
      const followUp = previous ? expand(ctx, previous, deps) : undefined;
      const original = await pending;
      ctx.signal?.throwIfAborted();
      if (!original.length) return { ...ctx, vectorMatches: [], chunks: [] };

      const rewrite = await (followUp ??
        (original[0].score < SELECTIVE_REWRITE_COSINE ? expand(ctx, previous, deps) : null));
      ctx.signal?.throwIfAborted();
      const limit = deps.candidateLimit ?? MERGED_CONTEXT_LIMIT;
      if (rewrite) {
        try {
          const [alternate, lists] = await Promise.all([
            rewrite.semantic === raw ? original : search(rewrite.semantic, deps.expansionEmbedder),
            repo.searchBm25(rewrite.en, rewrite.vi, KEYWORD_SEARCH_LIMIT),
          ]);
          if (alternate.length) {
            const chunks = fuseSearch(
              original,
              alternate,
              lists.english,
              lists.original,
              "rewritten",
              limit,
            );
            return {
              ...ctx,
              previousQuestion: previous,
              chunks,
              vectorMatches: [...original, ...alternate],
            };
          }
        } catch {
          logger.warn("chat.bilingual_expansion_failed", {});
        }
      }
      ctx.signal?.throwIfAborted();
      try {
        const vi = questionLanguage(raw) === "vi";
        const english = vi ? await deps.translate(raw) : raw;
        const lists = await repo.searchBm25(english, vi ? raw : "", KEYWORD_SEARCH_LIMIT);
        const chunks = fuseSearch(
          original,
          [],
          lists.english,
          lists.original,
          vi ? "bilingual" : "english",
          limit,
        );
        return { ...ctx, previousQuestion: previous, chunks, vectorMatches: original };
      } catch {
        logger.warn("chat.bilingual_lexical_failed", {});
        return {
          ...ctx,
          previousQuestion: previous,
          chunks: fuseSearch(original, [], [], [], "english", limit),
          vectorMatches: original,
        };
      }
    },
  };
}
