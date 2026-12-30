import "server-only";
import type { AiModelId } from "./gateway.constants";

/**
 * List prices in USD per million tokens, for the eval meter and the answer telemetry (ADR 0046). A
 * model that is not here gets no cost, never a guess. Input uses the cache-write price, the highest
 * one, so an estimate is not too low. Read 2026-12-30: https://developers.openai.com/api/docs/pricing.md
 * and https://ai.google.dev/gemini-api/docs/pricing.
 */
export const MODEL_PRICES: Partial<Record<AiModelId, { input: number; output: number }>> = {
  "openai-compatible:gpt-6-luna": { input: 0.125, output: 0.5 },
  "google:gemini-embedding-001": { input: 0.15, output: 0 },
};

export const VND_PER_USD = 26_500;
