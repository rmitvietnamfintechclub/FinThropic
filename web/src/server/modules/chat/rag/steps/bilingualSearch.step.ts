import "server-only";
import type { Embedder, LanguageModel } from "@/server/ai/ports";
import type { BilingualSearchRepository } from "@/server/modules/documents";
import { logger } from "@/server/utils/logger";
import {
  KEYWORD_SEARCH_LIMIT,
  MERGED_CONTEXT_LIMIT,
  REWRITE_TIMEOUT_MS,
  SELECTIVE_REWRITE_COSINE,
  SHORT_QUESTION_WORDS,
  VECTOR_SEARCH_LIMIT,
} from "../../constants/chat.constants";
import { fuseSearch, parseExpansion, SEARCH_PROMPT } from "../bilingual";
import { CITATION_MARKER_REGEX } from "../citations";
import { isUnmarkedVietnamese, questionLanguage } from "../language";
import type { RagContext, RagStep } from "../types";
import {
  buildRewritePrompt,
  nonEmptyRecentHistory,
  withTimeout,
  type RewriteOutcome,
} from "./rewriteFollowUp.step";

export interface BilingualDeps {
  embedder: Embedder;
  expansionEmbedder?: Embedder;
  rewriter: LanguageModel;
  repository: (ctx: RagContext) => BilingualSearchRepository;
  translate: (text: string) => Promise<string>;
  timeoutMs?: number;
  candidateLimit?: number;
}

type ExpansionResult =
  | { outcome: "skipped" }
  | { outcome: "used"; rewrite: NonNullable<ReturnType<typeof parseExpansion>> }
  | {
      outcome: "timeout" | "fallback";
      reason: "timeout" | "invalid" | "error";
      errorName?: string;
    };

function allowedExpansionSource(history: RagContext["history"], question: string): string {
  return `${history
    .map((t) => t.text.replaceAll(CITATION_MARKER_REGEX, " "))
    .join(" ")} ${question}`.trim();
}

async function expand(
  ctx: RagContext,
  recentHistory: RagContext["history"],
  deps: BilingualDeps,
  signal?: AbortSignal,
): Promise<ExpansionResult> {
  try {
    const prompt = buildRewritePrompt(ctx.question, recentHistory);
    const result = await withTimeout(
      deps.rewriter.generate({ system: SEARCH_PROMPT, prompt }),
      deps.timeoutMs ?? REWRITE_TIMEOUT_MS,
      signal,
    );
    if (result.kind === "aborted") {
      return { outcome: "skipped" };
    }
    if (result.kind === "timeout") {
      return { outcome: "timeout", reason: "timeout" };
    }
    if (result.kind === "error") {
      return {
        outcome: "fallback",
        reason: "error",
        errorName: result.error instanceof Error ? result.error.name : "UnknownError",
      };
    }
    const parsed = parseExpansion(
      result.value.text,
      ctx.question,
      allowedExpansionSource(recentHistory, ctx.question),
    );
    return parsed
      ? { outcome: "used", rewrite: parsed }
      : { outcome: "fallback", reason: "invalid" };
  } catch (error) {
    // A rejected optional rewrite never replaces the original question.
    return {
      outcome: "fallback",
      reason: "error",
      errorName: error instanceof Error ? error.name : "UnknownError",
    };
  }
}

function isShortQuestion(question: string): boolean {
  return (question.match(/[\p{L}\p{N}]+/gu) ?? []).length <= SHORT_QUESTION_WORDS;
}

export function createBilingualSearchStep(deps: BilingualDeps): RagStep {
  return {
    name: "bilingualSearch",
    async run(ctx) {
      const repo = deps.repository(ctx);
      const recentHistory = nonEmptyRecentHistory(ctx.history);
      const previous =
        recentHistory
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
      const expandAbort = new AbortController();
      const onParentAbort = () => expandAbort.abort();
      if (ctx.signal?.aborted) expandAbort.abort();
      else ctx.signal?.addEventListener("abort", onParentAbort, { once: true });

      const pending = search(raw);
      const followUp =
        recentHistory.length > 0 ? expand(ctx, recentHistory, deps, expandAbort.signal) : undefined;
      const settledPhase = await (async () => {
        try {
          const original = await pending;
          ctx.signal?.throwIfAborted();
          if (!original.length) {
            expandAbort.abort();
            logger.info("chat.bilingual_rewrite", {
              ran: Boolean(followUp),
              outcome: "skipped" satisfies RewriteOutcome,
              historyMessages: recentHistory.length,
            });
            return null;
          }

          const expResult =
            followUp !== undefined
              ? await followUp
              : original[0].score < SELECTIVE_REWRITE_COSINE || isUnmarkedVietnamese(raw)
                ? await expand(ctx, recentHistory, deps, expandAbort.signal)
                : null;
          ctx.signal?.throwIfAborted();
          return { original, expResult };
        } finally {
          expandAbort.abort();
          ctx.signal?.removeEventListener("abort", onParentAbort);
        }
      })();
      if (!settledPhase) return { ...ctx, vectorMatches: [], chunks: [] };
      const { original, expResult } = settledPhase;
      const limit = deps.candidateLimit ?? MERGED_CONTEXT_LIMIT;

      if (expResult === null || expResult.outcome === "skipped") {
        logger.info("chat.bilingual_rewrite", {
          ran: expResult !== null,
          outcome: "skipped" satisfies RewriteOutcome,
          historyMessages: recentHistory.length,
        });
      } else if (expResult.outcome === "used") {
        logger.info("chat.bilingual_rewrite", {
          ran: true,
          outcome: "used" satisfies RewriteOutcome,
          historyMessages: recentHistory.length,
          questionLength: raw.length,
        });
        const rewrite = expResult.rewrite;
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
              isShortQuestion(raw) ? "shortRewritten" : "rewritten",
              limit,
            );
            return {
              ...ctx,
              previousQuestion: previous,
              searchQuestion: rewrite.semantic,
              chunks,
              vectorMatches: [...original, ...alternate],
            };
          }
        } catch {
          logger.warn("chat.bilingual_expansion_failed", {});
        }
      } else {
        logger.warn("chat.bilingual_rewrite_fallback", {
          ran: true,
          outcome: expResult.outcome satisfies RewriteOutcome,
          reason: expResult.reason,
          ...(expResult.errorName ? { errorName: expResult.errorName } : {}),
          historyMessages: recentHistory.length,
          questionLength: raw.length,
        });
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
