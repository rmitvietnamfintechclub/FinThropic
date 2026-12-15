import "server-only";
import { ProviderError } from "@/server/ai/errors";
import type { LanguageModel } from "@/server/ai/ports";
import { FALLBACK_REPLY } from "../../constants/chat.constants";
import { citationsForText } from "../citations";
import { buildPrompt, SYSTEM_PROMPT } from "../prompt";
import type { RagContext, RagStep } from "../types";
import { bareFallbackSentence, CitationStreamFilter } from "./stream.step";

/**
 * Ask the model to answer only from the retrieved chunks, with numbered citations.
 * When `ctx.onDelta` is supplied and `model.stream` is available (#405), streams safe deltas
 * through `CitationStreamFilter` so removed citations and the fallback reply never stream.
 * A provider failure or timeout surfaces as ProviderError (a service error), never as the fallback reply.
 *
 * Owner: AI/RAG 3 while AI/RAG 1 is away until 14/12. PBI-004, PBI-028.1.
 */
export function createGenerateStep(model: LanguageModel): RagStep {
  return {
    name: "generate",
    async run(ctx: RagContext): Promise<RagContext> {
      const prompt = buildPrompt(ctx.rewritten ?? ctx.question, ctx.chunks);
      const text =
        ctx.onDelta && model.stream
          ? await streamModel(model.stream.bind(model), {
              system: SYSTEM_PROMPT,
              prompt,
              signal: ctx.signal,
              chunkCount: ctx.chunks.length,
              onDelta: ctx.onDelta,
            })
          : (await callModel(model, { system: SYSTEM_PROMPT, prompt })).text;
      if (text.trim() === "") {
        throw new ProviderError("failure", "language model returned no text");
      }
      if (isFallback(text)) {
        return { ...ctx, answer: FALLBACK_REPLY, citations: [], outcome: "not_available" };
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
 * Compare with those stripped, so a near-miss is still a refusal and never an answer.
 */
function isFallback(text: string): boolean {
  return bareFallbackSentence(text) === bareFallbackSentence(FALLBACK_REPLY);
}

async function streamModel(
  stream: NonNullable<LanguageModel["stream"]>,
  input: {
    system: string;
    prompt: string;
    signal?: AbortSignal;
    chunkCount: number;
    onDelta: (text: string) => void;
  },
): Promise<string> {
  const filter = new CitationStreamFilter(input.chunkCount);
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
