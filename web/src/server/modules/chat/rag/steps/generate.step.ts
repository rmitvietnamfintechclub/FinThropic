import "server-only";
import { ProviderError } from "@/server/ai/errors";
import type { LanguageModel } from "@/server/ai/ports";
import { FALLBACK_REPLY, FALLBACK_REPLY_VI } from "../../constants/chat.constants";
import { citationsForText, type CitationChunkInput } from "../citations";
import { fallbackReplyFor, questionLanguage } from "../language";
import { buildPrompt, SYSTEM_PROMPT } from "../prompt";
import type { RagContext, RagStep } from "../types";
import { canAttemptInformalRewrite } from "./rewriteInformal.step";
import { bareFallbackSentence, CitationStreamFilter } from "./stream.step";

export interface InformalFallbackRetryResult {
  ctx: RagContext;
  /** True when the rewritten search produced at least one chunk above RELEVANCE_THRESHOLD. */
  shouldGenerate: boolean;
}

const BARE_FALLBACK_EN = bareFallbackSentence(FALLBACK_REPLY);
const BARE_FALLBACK_VI = bareFallbackSentence(FALLBACK_REPLY_VI);

/**
 * Ask the model to answer only from the retrieved chunks, with numbered citations.
 * When `ctx.onDelta` is supplied and `model.stream` is available (#405), streams safe deltas
 * through `CitationStreamFilter` so removed citations and fallback replies never stream.
 * A provider failure or timeout surfaces as ProviderError (a service error), never as the fallback reply.
 * When `onFallback` is supplied (#416) and an unrewritten first question receives the fallback
 * reply, retries retrieval and generation once with a rewritten standalone query; retry errors fall
 * back safely instead of throwing (unless streaming deltas were already emitted to the caller).
 *
 * Owner: AI/RAG 3 while AI/RAG 1 is away until 14/12. PBI-004, PBI-028.1, PBI-052, PBI-054.
 */
export function createGenerateStep(
  model: LanguageModel,
  options?: { onFallback?: (ctx: RagContext) => Promise<InformalFallbackRetryResult> },
): RagStep {
  return {
    name: "generate",
    async run(ctx: RagContext): Promise<RagContext> {
      const prompt = buildPrompt(ctx.rewritten ?? ctx.question, ctx.chunks, ctx.previousQuestion);
      const text =
        ctx.onDelta && model.stream
          ? await streamModel(model.stream.bind(model), {
              system: SYSTEM_PROMPT,
              prompt,
              signal: ctx.signal,
              chunks: ctx.chunks,
              onDelta: ctx.onDelta,
            })
          : (await callModel(model, { system: SYSTEM_PROMPT, prompt })).text;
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
            let retryEmittedAny = false;
            try {
              const retryPrompt = buildPrompt(
                retried.rewritten ?? retried.question,
                retried.chunks,
              );
              const retryText =
                retried.onDelta && model.stream
                  ? await streamModel(model.stream.bind(model), {
                      system: SYSTEM_PROMPT,
                      prompt: retryPrompt,
                      signal: retried.signal,
                      chunks: retried.chunks,
                      onDelta: (delta) => {
                        retryEmittedAny = true;
                        retried.onDelta?.(delta);
                      },
                    })
                  : (await callModel(model, { system: SYSTEM_PROMPT, prompt: retryPrompt })).text;
              if (retryText.trim() !== "" && !isFallback(retryText)) {
                return {
                  ...retried,
                  answer: retryText,
                  citations: citationsForText(retryText, retried.chunks),
                  outcome: "answered",
                };
              }
            } catch (error) {
              // If the retry already streamed partial text to the client, surface the error so the
              // controller closes the stream without `done` and saves nothing (#404 AC3).
              if (retryEmittedAny) throw error;
              // Pre-delta retry failure must not turn a refusal into a 503 (#416 AC3).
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
  const bare = bareFallbackSentence(text);
  return bare === BARE_FALLBACK_EN || bare === BARE_FALLBACK_VI;
}

async function streamModel(
  stream: NonNullable<LanguageModel["stream"]>,
  input: {
    system: string;
    prompt: string;
    signal?: AbortSignal;
    chunks: readonly CitationChunkInput[];
    onDelta: (text: string) => void;
  },
): Promise<string> {
  const filter = new CitationStreamFilter(input.chunks);
  let fullText = "";
  try {
    for await (const chunk of stream({
      system: input.system,
      prompt: input.prompt,
      signal: input.signal,
    })) {
      fullText += chunk;
      const safe = filter.push(chunk);
      if (safe.length > 0) {
        input.onDelta(safe);
      }
    }
    const tail = filter.flush();
    if (tail.length > 0) {
      input.onDelta(tail);
    }
    return fullText;
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    const timedOut =
      error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    throw Object.assign(
      new ProviderError(timedOut ? "timeout" : "failure", "language model stream failed"),
      { cause: error },
    );
  }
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
