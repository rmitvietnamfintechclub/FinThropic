import "server-only";
// Ports: the AI part never calls Gemini (or any provider) directly. It calls these interfaces.
// Swapping the provider means writing one adapter, not editing the pipeline (Appendix G4).

export type EmbedTask = "document" | "query";

export interface Embedder {
  /** Returns one normalized vector per text. Same model for documents and questions. */
  embed(texts: string[], task: EmbedTask): Promise<number[][]>;
}

export interface LanguageModel {
  generate(input: { system: string; prompt: string }): Promise<{ text: string; tokens: number }>;
  /**
   * Optional streaming generation (#405, PBI-028.1). Yields text deltas as the provider writes
   * them and throws ProviderError on timeout or failure. Callers fall back to `generate()` when
   * an adapter or test double does not implement `stream`.
   */
  stream?(input: { system: string; prompt: string; signal?: AbortSignal }): AsyncIterable<string>;
}

export interface Reranker {
  /** Returns the indexes of `passages`, best first, with a score for each. */
  rerank(
    query: string,
    passages: string[],
    signal?: AbortSignal,
  ): Promise<{ index: number; score: number }[]>;
}
