import "server-only";

/**
 * Providers registered in adapters/gateway.ts. To add one: install `@ai-sdk/<name>`, add its name here, then the
 * type checker asks for its entry in PROVIDERS in that file.
 */
export const AI_PROVIDERS = ["google", "openai-compatible"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];
/** "provider:model", for example "google:gemini-embedding-001". Set by the AI_*_MODEL variables in server/config/env.ts. */
export type AiModelId = `${AiProvider}:${string}`;

/** Embedding models stay on Google so stored vectors and queries keep the same 768-dimension space. */
export const AI_EMBEDDING_PROVIDERS = ["google"] as const;
export type AiEmbeddingProvider = (typeof AI_EMBEDDING_PROVIDERS)[number];
export type AiEmbeddingModelId = `${AiEmbeddingProvider}:${string}`;

function parseModelId<T extends string>(
  value: unknown,
  providers: readonly T[],
): { provider: T; model: string } | undefined {
  if (typeof value !== "string" || /\s/.test(value)) return undefined;
  const separator = value.indexOf(":");
  const provider = providers.find((name) => name === value.slice(0, separator));
  const model = value.slice(separator + 1);
  return separator > 0 && provider && model ? { provider, model } : undefined;
}

/**
 * Splits "provider:model". Undefined when the provider is not registered, the model part is empty or the value holds
 * any whitespace, so a stray space in the env stops the app at start-up instead of failing the first call.
 */
export function parseAiModelId(
  value: unknown,
): { provider: AiProvider; model: string } | undefined {
  return parseModelId(value, AI_PROVIDERS);
}

/** Like parseAiModelId, restricted to providers registered for embeddings (AI_EMBEDDING_MODEL). */
export function parseAiEmbeddingModelId(
  value: unknown,
): { provider: AiEmbeddingProvider; model: string } | undefined {
  return parseModelId(value, AI_EMBEDDING_PROVIDERS);
}

// Draft models (PBI-004). PBI-020 and PBI-027 pick the final ones by measurement and set them in the environment.
export const DEFAULT_EMBEDDING_MODEL: AiEmbeddingModelId = "google:gemini-embedding-001";
export const DEFAULT_REWRITE_MODEL: AiModelId = "google:gemini-3.1-flash-lite";
export const SEARCH_REWRITE_TIMEOUT_MS = 5000;
export const SEARCH_REWRITE_OUTPUT_TOKENS = 256;
export const DEFAULT_CHAT_MODEL: AiModelId = "google:gemini-3.5-flash-lite";
export const DEFAULT_RERANK_MODEL: AiModelId = DEFAULT_CHAT_MODEL;
export const RERANK_CALL_TIMEOUT_MS = 5_000;
export const RERANK_OUTPUT_TOKENS = 128;
export const RERANK_SNIPPET_CHARS = 1_200;

/** Reasoning effort of the answer on an openai-compatible model (AI_CHAT_REASONING_EFFORT). */
export const CHAT_REASONING_EFFORTS = ["none", "low", "medium", "high"] as const;

/** Matches the vector(768) column. Changing it needs a migration and a re-index. */
export const EMBEDDING_DIMENSIONS = 768;

/** Per attempt. A call gets one retry, so the worst case is twice this plus AI_RETRY_DELAY_MS. */
export const AI_TIMEOUT_MS = 15_000;
export const AI_ATTEMPTS = 2;
/** Wait before the retry that follows a retryable API error (429, 5xx), so it does not hit the same limit at once. */
export const AI_RETRY_DELAY_MS = 1_000;
