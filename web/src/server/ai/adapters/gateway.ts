import "server-only";
import { createGoogle } from "@ai-sdk/google";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { APICallError, createProviderRegistry, embedMany, generateText } from "ai";
import { type Env, getEnv } from "@/server/config/env";
import { logger } from "@/server/utils/logger";
import {
  AI_ATTEMPTS,
  AI_RETRY_DELAY_MS,
  AI_TIMEOUT_MS,
  type AiEmbeddingModelId,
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
 * One entry per provider: how to build it from the environment, and its embedding options. The vector size goes
 * through the SDK's own `dimensions` setting, so only provider-specific options live here.
 */
const PROVIDERS: Record<
  AiProvider,
  { create: (env: Env) => Provider | undefined; embedOptions: (task: EmbedTask) => EmbedOptions }
> = {
  google: {
    create: (env) => createGoogle({ apiKey: env.GEMINI_API_KEY }),
    embedOptions: (task) => ({
      google: { taskType: task === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT" },
    }),
  },
  "openai-compatible": {
    create: (env) =>
      env.OPENAI_COMPATIBLE_BASE_URL && env.OPENAI_COMPATIBLE_API_KEY
        ? createOpenAICompatible({
            name: "openai-compatible",
            baseURL: env.OPENAI_COMPATIBLE_BASE_URL,
            apiKey: env.OPENAI_COMPATIBLE_API_KEY,
          })
        : undefined,
    embedOptions: () => undefined,
  },
};

function createRegistry(env: Env) {
  const entries = Object.entries(PROVIDERS).flatMap(([name, entry]) => {
    const instance = entry.create(env);
    return instance ? [[name, instance] as const] : [];
  });
  return createProviderRegistry(Object.fromEntries(entries) as Record<AiProvider, Provider>);
}

let cachedRegistry: { key: string; value: ReturnType<typeof createRegistry> } | undefined;
function providers() {
  const env = getEnv();
  const key = `${env.GEMINI_API_KEY}\0${env.OPENAI_COMPATIBLE_BASE_URL ?? ""}\0${env.OPENAI_COMPATIBLE_API_KEY ?? ""}`;
  if (cachedRegistry?.key === key) return cachedRegistry.value;
  const value = createRegistry(env);
  cachedRegistry = { key, value };
  return value;
}

/** The embedding model in use and its vector size. Store `model` with each chunk; the eval keys its cache on it. */
export function embeddingModelInfo(): { model: AiEmbeddingModelId; dimensions: number } {
  return { model: getEnv().AI_EMBEDDING_MODEL, dimensions: EMBEDDING_DIMENSIONS };
}

const TIMED_OUT = Symbol("timed out");

type CallResult<T> = { ok: true; value: T } | { ok: false; error: ProviderError; status?: number };

/**
 * Runs `call` with a timeout per attempt and up to `maxAttempts` total attempts. The SDK's own retries are off
 * (`maxRetries: 0`): they never retry a hang and they wait 2 s first. A retry happens after a timeout, or
 * AI_RETRY_DELAY_MS after an error the SDK marks retryable (network, 408, 409, 429, 5xx); anything else (a 400,
 * a bad key, a malformed response) fails at once. Returns a typed result so chat fallback can inspect the failure
 * without throwing early. The race is on purpose: it is a hard deadline even if a provider package or fetch ignores
 * the abort signal.
 */
async function tryCall<T>(
  operation: string,
  model: AiModelId,
  call: (signal: AbortSignal) => Promise<T>,
  maxAttempts = AI_ATTEMPTS,
  logFailure = true,
): Promise<CallResult<T>> {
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
      return { ok: true, value: await Promise.race([call(controller.signal), timeout]) };
    } catch (error) {
      const apiError = APICallError.isInstance(error) ? error : undefined;
      const kind = error === TIMED_OUT ? "timeout" : "failure";
      if (logFailure) {
        logger.warn("ai call failed", {
          operation,
          model,
          attempt,
          kind,
          status: apiError?.statusCode,
          // The class name only (TypeError, AI_LoadAPIKeyError): the message can hold prompt text.
          error: error instanceof Error ? error.name : undefined,
        });
      }
      const retryable = kind === "timeout" || apiError?.isRetryable === true;
      if (!retryable || attempt >= maxAttempts) {
        return {
          ok: false,
          error: new ProviderError(kind, `AI ${operation} ${kind} on ${model}`),
          status: apiError?.statusCode,
        };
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

export const gatewayEmbedder: Embedder = {
  async embed(texts, task) {
    if (texts.length === 0) return [];
    const modelId = getEnv().AI_EMBEDDING_MODEL;
    const parsed = parseAiEmbeddingModelId(modelId);
    if (!parsed) throw new ProviderError("failure", `AI embed model ${modelId} is not registered`);
    const model = providers().embeddingModel(modelId);
    // Only the provider call is retried: a response with the wrong shape will not fix itself on a second paid call.
    const result = await tryCall("embed", modelId, (abortSignal) =>
      embedMany({
        model,
        values: texts,
        dimensions: EMBEDDING_DIMENSIONS,
        providerOptions: PROVIDERS[parsed.provider].embedOptions(task),
        maxRetries: 0,
        abortSignal,
      }),
    );
    if (!result.ok) throw result.error;
    const { embeddings } = result.value;
    if (embeddings.length !== texts.length) {
      throw new ProviderError("failure", "AI embed returned the wrong number of vectors");
    }
    return embeddings.map((values) => {
      if (values.length !== EMBEDDING_DIMENSIONS) {
        throw new ProviderError("failure", "AI embed returned a vector of the wrong size");
      }
      return normalize(values);
    });
  },
};

async function tryGenerate(
  modelId: AiModelId,
  input: { system: string; prompt: string },
  maxAttempts: number,
  logFailure: boolean,
): Promise<CallResult<{ text: string; tokens: number }>> {
  const model = providers().languageModel(modelId);
  const result = await tryCall(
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
    maxAttempts,
    logFailure,
  );
  if (!result.ok) return result;
  if (!result.value.text.trim()) {
    return { ok: false, error: new ProviderError("failure", "AI generate returned no text") };
  }
  return {
    ok: true,
    value: { text: result.value.text, tokens: result.value.usage.totalTokens ?? 0 },
  };
}

export const gatewayLanguageModel: LanguageModel = {
  async generate(input) {
    const env = getEnv();
    const primaryModel = env.AI_CHAT_MODEL;
    const fallbackModel = env.AI_CHAT_FALLBACK_MODEL;
    if (!fallbackModel) {
      const res = await tryGenerate(primaryModel, input, AI_ATTEMPTS, true);
      if (!res.ok) throw res.error;
      return res.value;
    }
    // Primary gets 1 attempt when fallback is configured so worst-case latency stays ~46 s instead of ~62 s.
    const primaryRes = await tryGenerate(primaryModel, input, 1, false);
    if (primaryRes.ok) return primaryRes.value;
    logger.warn("ai chat fallback", {
      primaryModel,
      fallbackModel,
      kind: primaryRes.error.kind,
      ...(primaryRes.status !== undefined ? { status: primaryRes.status } : {}),
    });
    const fallbackRes = await tryGenerate(fallbackModel, input, AI_ATTEMPTS, true);
    if (!fallbackRes.ok) throw fallbackRes.error;
    return fallbackRes.value;
  },
};
