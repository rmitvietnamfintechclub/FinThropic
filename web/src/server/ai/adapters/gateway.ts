import "server-only";
import { createGoogle } from "@ai-sdk/google";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { APICallError, createProviderRegistry, embedMany, generateText, streamText } from "ai";
import { type Env, getEnv } from "@/server/config/env";
import { logger } from "@/server/utils/logger";
import {
  AI_ATTEMPTS,
  SEARCH_REWRITE_MODEL,
  SEARCH_REWRITE_OUTPUT_TOKENS,
  SEARCH_REWRITE_TIMEOUT_MS,
  AI_RETRY_DELAY_MS,
  AI_TIMEOUT_MS,
  type AiEmbeddingModelId,
  type AiEmbeddingProvider,
  type AiModelId,
  type AiProvider,
  EMBEDDING_DIMENSIONS,
  parseAiEmbeddingModelId,
} from "../constants/gateway.constants";
import { ProviderError } from "../errors";
import type { EmbedTask, Embedder, LanguageModel } from "../ports";

// The AI gateway, on the Vercel AI SDK (ADR 0014). Only adapters/ (this file and its test) may import `ai` or `@ai-sdk/*`. Owner: AI/RAG 3 while AI/RAG 1 is away until 14/12.
// Models are "provider:model" strings from AI_EMBEDDING_MODEL, AI_CHAT_MODEL and AI_CHAT_FALLBACK_MODEL, so switching models is an env change.
// Embedding rules: task type document for chunks and query for questions, same model on both sides,
// 768 dimensions, normalized, and the model name and pipeline version stored with each chunk.
// Never log the prompt, the question, answer, document text, URL or key: logs carry the operation, model, attempt and status only.

type EmbedOptions = Parameters<typeof embedMany>[0]["providerOptions"];
type Provider = Parameters<typeof createProviderRegistry>[0][string];

/**
 * One builder per provider (`undefined` when an optional provider is unconfigured) and embedding options for
 * embedding-capable providers only. Vector size goes through the SDK's own `dimensions` setting.
 */
const PROVIDERS: Record<AiProvider, (env: Env) => Provider | undefined> = {
  google: (env) => createGoogle({ apiKey: env.GEMINI_API_KEY }),
  "openai-compatible": (env) =>
    env.OPENAI_COMPATIBLE_BASE_URL && env.OPENAI_COMPATIBLE_API_KEY
      ? createOpenAICompatible({
          name: "openai-compatible",
          baseURL: env.OPENAI_COMPATIBLE_BASE_URL,
          apiKey: env.OPENAI_COMPATIBLE_API_KEY,
        })
      : undefined,
};

const EMBED_OPTIONS: Record<AiEmbeddingProvider, (task: EmbedTask) => EmbedOptions> = {
  google: (task) => ({
    google: { taskType: task === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT" },
  }),
};

function createRegistry(env: Env) {
  const entries = Object.entries(PROVIDERS).flatMap(([name, build]) => {
    const instance = build(env);
    return instance ? [[name, instance] as const] : [];
  });
  return createProviderRegistry(Object.fromEntries(entries) as Record<AiProvider, Provider>);
}

let registry: ReturnType<typeof createRegistry> | undefined;
function providers() {
  registry ??= createRegistry(getEnv());
  return registry;
}

/** The embedding model in use and its vector size. Store `model` with each chunk; the eval keys its cache on it. */
export function embeddingModelInfo(): { model: AiEmbeddingModelId; dimensions: number } {
  return { model: getEnv().AI_EMBEDDING_MODEL, dimensions: EMBEDDING_DIMENSIONS };
}

const TIMED_OUT = Symbol("timed out");

interface FailureDetail {
  kind: "timeout" | "failure";
  status?: number;
  error?: string;
}

interface RetryOptions {
  maxAttempts?: number;
  logFailure?: boolean;
  onExhausted?: (detail: FailureDetail) => void;
}

/**
 * Runs `call` with a timeout per attempt and up to `maxAttempts` total attempts. The SDK's own retries are off
 * (`maxRetries: 0`): they never retry a hang and they wait 2 s first. A retry happens after a timeout, or
 * AI_RETRY_DELAY_MS after an error the SDK marks retryable (network, 408, 409, 429, 5xx); anything else (a 400,
 * a bad key, a malformed response) fails at once. Throws ProviderError when attempts are exhausted. The race is
 * on purpose: it is a hard deadline even if a provider package or fetch ignores the abort signal.
 */
async function withRetry<T>(
  operation: string,
  model: AiModelId,
  call: (signal: AbortSignal) => Promise<T>,
  options?: RetryOptions,
): Promise<T> {
  const maxAttempts = options?.maxAttempts ?? AI_ATTEMPTS;
  const logFailure = options?.logFailure ?? true;
  for (let attempt = 1; ; attempt += 1) {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(TIMED_OUT);
      }, AI_TIMEOUT_MS);
    });
    try {
      return await Promise.race([call(controller.signal), timeout]);
    } catch (error) {
      const apiError = APICallError.isInstance(error) ? error : undefined;
      const kind = error === TIMED_OUT ? "timeout" : "failure";
      const errorName = error instanceof Error ? error.name : undefined;
      if (logFailure) {
        logger.warn("ai call failed", {
          operation,
          model,
          attempt,
          kind,
          status: apiError?.statusCode,
          // The class name only (TypeError, AI_LoadAPIKeyError): the message can hold prompt text.
          error: errorName,
        });
      }
      const retryable = kind === "timeout" || apiError?.isRetryable === true;
      if (!retryable || attempt >= maxAttempts) {
        options?.onExhausted?.({ kind, status: apiError?.statusCode, error: errorName });
        throw new ProviderError(kind, `AI ${operation} ${kind} on ${model}`);
      }
      // A timeout already waited AI_TIMEOUT_MS; a rate limit or 5xx gets a pause before the retry.
      if (kind === "failure") {
        await new Promise((resolve) => setTimeout(resolve, AI_RETRY_DELAY_MS));
      }
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Some models (gemini-embedding-001 among them) normalize only their full-size output, so a shorter vector is scaled here. */
function normalize(values: number[]): number[] {
  const norm = Math.hypot(...values);
  if (!Number.isFinite(norm) || norm === 0) {
    throw new ProviderError("failure", "AI embed returned a zero vector");
  }
  return values.map((value) => value / norm);
}

// One bounded attempt, no chat fallback model and no automatic paid retry.
export const gatewayQueryRewriter: LanguageModel = {
  async generate({ system, prompt }) {
    const result = await generateText({
      model: providers().languageModel(SEARCH_REWRITE_MODEL),
      instructions: system,
      prompt,
      temperature: 0,
      maxOutputTokens: SEARCH_REWRITE_OUTPUT_TOKENS,
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(SEARCH_REWRITE_TIMEOUT_MS),
      providerOptions: { google: { thinkingConfig: { thinkingLevel: "minimal" } } },
    });
    return { text: result.text, tokens: result.usage.totalTokens ?? 0 };
  },
};

async function embed(texts: string[], task: EmbedTask, options?: RetryOptions) {
  if (texts.length === 0) return [];
  const modelId = getEnv().AI_EMBEDDING_MODEL;
  const parsed = parseAiEmbeddingModelId(modelId);
  if (!parsed) throw new ProviderError("failure", `AI embed model ${modelId} is not registered`);
  const model = providers().embeddingModel(modelId);
  // Only the provider call is retried: a response with the wrong shape will not fix itself on a second paid call.
  const { embeddings } = await withRetry(
    "embed",
    modelId,
    (abortSignal) =>
      embedMany({
        model,
        values: texts,
        dimensions: EMBEDDING_DIMENSIONS,
        providerOptions: EMBED_OPTIONS[parsed.provider](task),
        maxRetries: 0,
        abortSignal,
      }),
    options,
  );
  if (embeddings.length !== texts.length) {
    throw new ProviderError("failure", "AI embed returned the wrong number of vectors");
  }
  return embeddings.map((values) => {
    if (values.length !== EMBEDDING_DIMENSIONS) {
      throw new ProviderError("failure", "AI embed returned a vector of the wrong size");
    }
    return normalize(values);
  });
}
export const gatewayEmbedder: Embedder = { embed };
export const expansionEmbedder: Embedder = {
  embed: (texts, task) => embed(texts, task, { maxAttempts: 1 }),
};

async function generateWithModel(
  modelId: AiModelId,
  input: { system: string; prompt: string },
  options?: RetryOptions,
): Promise<{ text: string; tokens: number }> {
  const model = providers().languageModel(modelId);
  const result = await withRetry(
    "generate",
    modelId,
    (abortSignal) =>
      generateText({
        model,
        instructions: input.system,
        prompt: input.prompt,
        maxRetries: 0,
        abortSignal,
      }),
    options,
  );
  if (!result.text.trim()) {
    options?.onExhausted?.({ kind: "failure", error: "EmptyResponse" });
    throw new ProviderError("failure", "AI generate returned no text");
  }
  return { text: result.text, tokens: result.usage.totalTokens ?? 0 };
}

async function* streamWithModel(
  modelId: AiModelId,
  input: { system: string; prompt: string; signal?: AbortSignal },
  options?: { onFailure?: (detail: FailureDetail) => void; logFailure?: boolean },
): AsyncGenerator<string, void, void> {
  const model = providers().languageModel(modelId);
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, AI_TIMEOUT_MS);

  const onExternalAbort = () => controller.abort();
  if (input.signal) {
    if (input.signal.aborted) {
      controller.abort();
    } else {
      input.signal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  let hasNonWhitespace = false;
  let pendingLeadingWhitespace = "";
  try {
    const result = streamText({
      model,
      instructions: input.system,
      prompt: input.prompt,
      maxRetries: 0,
      abortSignal: controller.signal,
      // Suppress the SDK's default console.error so raw provider errors (which may include URLs or
      // prompt text) never bypass our structured redacting logger; fullStream surfaces them below.
      onError: () => {},
    });
    for await (const part of result.fullStream) {
      if (part.type === "error") {
        throw part.error;
      }
      if (part.type === "abort") {
        const abortError = new Error("AI stream aborted");
        abortError.name = "AbortError";
        throw abortError;
      }
      if (part.type !== "text-delta") continue;
      const delta = part.text;
      if (delta.length === 0) continue;
      if (!hasNonWhitespace) {
        if (delta.trim() === "") {
          pendingLeadingWhitespace += delta;
          continue;
        }
        hasNonWhitespace = true;
        yield pendingLeadingWhitespace + delta;
        pendingLeadingWhitespace = "";
        continue;
      }
      yield delta;
    }
    if (timedOut || input.signal?.aborted) {
      const abortError = new Error("AI stream aborted");
      abortError.name = "AbortError";
      throw abortError;
    }
    if (!hasNonWhitespace) {
      options?.onFailure?.({ kind: "failure", error: "EmptyResponse" });
      throw new ProviderError("failure", "AI stream returned no text");
    }
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    if (input.signal?.aborted && !timedOut) {
      throw error;
    }
    const apiError = APICallError.isInstance(error) ? error : undefined;
    const kind: "timeout" | "failure" = timedOut ? "timeout" : "failure";
    const errorName = error instanceof Error ? error.name : undefined;
    if (options?.logFailure ?? true) {
      logger.warn("ai call failed", {
        operation: "stream",
        model: modelId,
        attempt: 1,
        kind,
        status: apiError?.statusCode,
        error: errorName,
      });
    }
    options?.onFailure?.({ kind, status: apiError?.statusCode, error: errorName });
    throw new ProviderError(kind, `AI stream ${kind} on ${modelId}`);
  } finally {
    clearTimeout(timer);
    input.signal?.removeEventListener("abort", onExternalAbort);
  }
}

export const gatewayLanguageModel: LanguageModel = {
  async generate(input) {
    const env = getEnv();
    const primaryModel = env.AI_CHAT_MODEL;
    const fallbackModel = env.AI_CHAT_FALLBACK_MODEL;
    if (!fallbackModel) {
      return generateWithModel(primaryModel, input);
    }
    let failure: FailureDetail | undefined;
    try {
      // Primary gets 1 attempt when fallback is configured so worst-case latency stays ~46 s instead of ~62 s.
      return await generateWithModel(primaryModel, input, {
        maxAttempts: 1,
        logFailure: false,
        onExhausted: (detail) => {
          failure = detail;
        },
      });
    } catch (caught) {
      const errorName = failure ? failure.error : caught instanceof Error ? caught.name : undefined;
      logger.warn("ai chat fallback", {
        primaryModel,
        fallbackModel,
        kind: failure?.kind ?? "failure",
        ...(failure?.status !== undefined ? { status: failure.status } : {}),
        ...(errorName ? { error: errorName } : {}),
      });
      return generateWithModel(fallbackModel, input);
    }
  },

  async *stream(input) {
    const env = getEnv();
    const primaryModel = env.AI_CHAT_MODEL;
    const fallbackModel = env.AI_CHAT_FALLBACK_MODEL;
    if (!fallbackModel) {
      yield* streamWithModel(primaryModel, input);
      return;
    }
    let emittedAny = false;
    let failure: FailureDetail | undefined;
    try {
      for await (const delta of streamWithModel(primaryModel, input, {
        logFailure: false,
        onFailure: (detail) => {
          failure = detail;
        },
      })) {
        emittedAny = true;
        yield delta;
      }
      return;
    } catch (caught) {
      // Never splice two models mid-sentence; only switch to the fallback if nothing was streamed yet.
      if (emittedAny || input.signal?.aborted) {
        if (emittedAny && !input.signal?.aborted) {
          logger.warn("ai call failed", {
            operation: "stream",
            model: primaryModel,
            attempt: 1,
            kind: failure?.kind ?? "failure",
            ...(failure?.status !== undefined ? { status: failure.status } : {}),
            ...(failure?.error ? { error: failure.error } : {}),
          });
        }
        throw caught;
      }
      const errorName = failure ? failure.error : caught instanceof Error ? caught.name : undefined;
      logger.warn("ai chat fallback", {
        primaryModel,
        fallbackModel,
        kind: failure?.kind ?? "failure",
        ...(failure?.status !== undefined ? { status: failure.status } : {}),
        ...(errorName ? { error: errorName } : {}),
      });
      yield* streamWithModel(fallbackModel, input);
    }
  },
};
