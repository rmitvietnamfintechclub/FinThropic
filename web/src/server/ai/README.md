# server/ai: the AI gateway

`ports.ts` has the interfaces (Embedder, LanguageModel, Reranker). `adapters/` has the gateway (`gateway.ts`) and test
fakes (`fake.ts`). The answering pipeline in `../modules/chat/rag/` depends on ports only.

The gateway runs on the Vercel AI SDK (ADR 0014, ADR 0018). A model is a `provider:model` string from the environment:
`AI_EMBEDDING_MODEL` (default `google:gemini-embedding-001`), `AI_CHAT_MODEL` (default `google:gemini-3.5-flash-lite`), and
optional `AI_CHAT_FALLBACK_MODEL`. `AI_REWRITE_MODEL` and `AI_RERANK_MODEL` name the models of the two short steps before the
answer, and `AI_CHAT_REASONING_EFFORT` sets the reasoning of an `openai-compatible:` answer (ADR 0044). Two chat providers are
registered: `google` and `openai-compatible` (`@ai-sdk/openai-compatible`). `AI_EMBEDDING_MODEL` only allows `google:` — `openai-compatible:` is rejected at start-up
because embeddings stay on Gemini 768d. Changing `AI_EMBEDDING_MODEL` means re-indexing every chunk.

`OPENAI_COMPATIBLE_BASE_URL` (`https` only) and `OPENAI_COMPATIBLE_API_KEY` are required only when the chat, fallback,
rewrite or rerank model uses `openai-compatible:`. Both stay on the server; `bun run check:bundle` scans the browser
build for `OPENAI_COMPATIBLE_API_KEY`.

`env.ts` rejects a provider the gateway does not register. To add a chat provider: install `@ai-sdk/<name>`, add its name to
`AI_PROVIDERS` in `constants/gateway.constants.ts`, then add its builder to `PROVIDERS` in `gateway.ts` (the type checker
asks for it). An embedding provider added only to `AI_PROVIDERS` is rejected for `AI_EMBEDDING_MODEL` at start-up: to
support embeddings too, also add its name to `AI_EMBEDDING_PROVIDERS` in `constants/gateway.constants.ts` and its
provider options to `EMBED_OPTIONS` in `gateway.ts`.

`errors.ts` has `ProviderError` (kind `timeout` or `failure`): without `AI_CHAT_FALLBACK_MODEL`, the gateway throws it once
its `15 s` per-attempt timeout and one retry are used up. When `AI_CHAT_FALLBACK_MODEL` is set, primary chat gets 1 attempt
(`15 s`); on any timeout, network, HTTP or empty-text failure it logs one `"ai chat fallback"` warning (models, `kind`,
HTTP `status` and error class name only — never prompt, answer, URL or key) and calls the fallback with full `15 s` + 1
retry (~46 s worst case vs ~62 s). Leave `AI_CHAT_FALLBACK_MODEL` unset during evaluation and benchmark runs so a single
run never mixes two chat models. `embeddingModelInfo()` returns the embedding model id and vector size, for the eval cache
and the chunk rows.
