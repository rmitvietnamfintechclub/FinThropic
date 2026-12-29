import "server-only";
import type { AiModelId } from "./gateway.constants";

/**
 * List prices in USD per million tokens, for the cost estimate in the telemetry (ADR 0046). A model
 * that is not here gets no cost, never a guess. Input uses the cache-write price, the highest one,
 * so the estimate is not too low. OpenAI: https://developers.openai.com/api/docs/pricing.md, read 2026-12-29.
 */
export const MODEL_PRICES: Partial<Record<AiModelId, { input: number; output: number }>> = {
  "openai-compatible:gpt-6-luna": { input: 0.125, output: 0.5 },
};
