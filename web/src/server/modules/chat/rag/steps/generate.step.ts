import "server-only";
import { ProviderError } from "@/server/ai/errors";
import type { LanguageModel } from "@/server/ai/ports";
import { FALLBACK_REPLY, FALLBACK_REPLY_VI } from "../../constants/chat.constants";
import { citationsForText } from "../citations";
import { fallbackReplyFor, questionLanguage } from "../language";
import { buildPrompt, SYSTEM_PROMPT } from "../prompt";
import type { RagContext, RagStep } from "../types";
import { canAttemptInformalRewrite } from "./rewriteInformal.step";

export interface InformalFallbackRetryResult {
  ctx: RagContext;
  /** True when the rewritten search produced at least one chunk above RELEVANCE_THRESHOLD. */
  shouldGenerate: boolean;
}

const BARE_FALLBACK_EN = bareSentence(FALLBACK_REPLY);
const BARE_FALLBACK_VI = bareSentence(FALLBACK_REPLY_VI);

/**
 * Ask the model to answer only from the retrieved chunks, with numbered citations.
 * A provider failure or timeout surfaces as ProviderError (a service error), never as the fallback reply.
 * When `onFallback` is supplied (#416) and an unrewritten first question receives the fallback
 * reply, retries retrieval and generation once with a rewritten standalone query; retry errors fall
 * back safely instead of throwing.
 *
 * Owner: AI/RAG 3 while AI/RAG 1 is away until 14/12. PBI-004, PBI-052, PBI-054.
 */
export function createGenerateStep(
  model: LanguageModel,
  options?: { onFallback?: (ctx: RagContext) => Promise<InformalFallbackRetryResult> },
): RagStep {
  return {
    name: "generate",
    async run(ctx: RagContext): Promise<RagContext> {
      const prompt = buildPrompt(ctx.rewritten ?? ctx.question, ctx.chunks);
      const { text } = await callModel(model, { system: SYSTEM_PROMPT, prompt });
      if (text.trim() === "") {
        throw new ProviderError("failure", "language model returned no text");
      }
      if (isFallback(text)) {
        if (options?.onFallback && canAttemptInformalRewrite(ctx)) {
          const { ctx: retried, shouldGenerate } = await options.onFallback({
            ...ctx,
            informalRewriteAttempted: true,
          });
          if (shouldGenerate) {
            try {
              const retryPrompt = buildPrompt(
                retried.rewritten ?? retried.question,
                retried.chunks,
              );
              const { text: retryText } = await callModel(model, {
                system: SYSTEM_PROMPT,
                prompt: retryPrompt,
              });
              if (retryText.trim() !== "" && !isFallback(retryText)) {
                return {
                  ...retried,
                  answer: retryText,
                  citations: citationsForText(retryText, retried.chunks),
                  outcome: "answered",
                };
              }
            } catch {
              // Retry generation failure must not turn an already-completed turn into a 503 (#416 AC3).
            }
          }
          return {
            ...retried,
            answer: fallbackReplyFor(questionLanguage(retried.rewritten ?? retried.question)),
            citations: [],
            outcome: "not_available",
          };
        }
        return {
          ...ctx,
          answer: fallbackReplyFor(questionLanguage(ctx.rewritten ?? ctx.question)),
          citations: [],
          outcome: "not_available",
        };
      }
      return {
        ...ctx,
        answer: text,
        citations: citationsForText(text, ctx.chunks),
        outcome: "answered",
      };
    },
  };
}

/**
 * The model may drop the full stop, quote the sentence or tack a citation onto it.
 * Compare with those stripped against both the English and Vietnamese fallback sentences (#424),
 * so a near-miss is still a refusal and never an answer.
 */
export function isFallback(text: string): boolean {
  const bare = bareSentence(text);
  return bare === BARE_FALLBACK_EN || bare === BARE_FALLBACK_VI;
}

function bareSentence(text: string): string {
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

async function callModel(model: LanguageModel, input: Parameters<LanguageModel["generate"]>[0]) {
  try {
    return await model.generate(input);
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    const timedOut =
      error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    // errors.ts stays as #216 shipped it, so the original error rides along as `cause` here.
    throw Object.assign(
      new ProviderError(timedOut ? "timeout" : "failure", "language model call failed"),
      { cause: error },
    );
  }
}
