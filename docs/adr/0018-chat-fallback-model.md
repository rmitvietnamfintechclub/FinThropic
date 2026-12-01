# 0018 Add an OpenAI-compatible chat provider with a Gemini fallback

Status: proposed
Date: 2026-12-01   Decided by: AI/RAG 3 (Minh Long)

## Context

The AI gateway runs on the Vercel AI SDK behind the `Embedder` and `LanguageModel` ports (ADR 0014). AI/RAG 3 can provide
a self-hosted OpenAI-compatible router endpoint (`openai-compatible:<model>`) for local chat generation
(`LanguageModel`), while embeddings (`google:gemini-embedding-001` at 768 dimensions) stay on Gemini so indexed chunk
vectors remain comparable. Because a self-hosted endpoint can go offline unexpectedly, Gemini stays configured as
`AI_CHAT_FALLBACK_MODEL`.

## Options

- **(a) Retrying the primary model only, with manual environment switches:** keeps `gateway.ts` unchanged and requires no
  fallback configuration, but if the self-hosted endpoint drops offline, chat requests fail after exhausting retries
  (~31 s) until someone edits the environment and restarts or redeploys.
- **(b) Registering `openai-compatible` and handling fallback inside `gateway.ts` behind `LanguageModel`:** keeps
  `ports.ts`, `runPipeline`, and every caller unchanged. When `AI_CHAT_FALLBACK_MODEL` is set, the primary gets 1
  attempt (`15 s`) and any failure triggers the fallback with its normal `15 s` timeout and 1 retry (~46 s worst case).
  Cost: one provider package (`@ai-sdk/openai-compatible`) and conditional validation in `env.ts`.
- **(c) Putting fallback logic in the chat pipeline (`runPipeline`):** keeps `gateway.ts` single-model, but leaks
  provider routing policy into RAG orchestration (`generate.step.ts` or `pipeline.ts`) and forces any other caller of
  `gatewayLanguageModel` to duplicate fallback handling.

## Decision

Option (b). Register `openai-compatible` via `@ai-sdk/openai-compatible` in `web/src/server/ai/adapters/gateway.ts`
(and `AI_PROVIDERS` in `web/src/server/ai/constants/gateway.constants.ts`) for `LanguageModel` only.

- **Embeddings stay on Gemini:** `web/src/server/config/env.ts` rejects `openai-compatible:` for `AI_EMBEDDING_MODEL` at
  start-up so embeddings remain on `google:` at 768 dimensions (ADR 0014).
- **Conditional provider configuration:** `env.ts` requires `OPENAI_COMPATIBLE_BASE_URL` (must be `https://...`) and
  `OPENAI_COMPATIBLE_API_KEY` only when `AI_CHAT_MODEL` or `AI_CHAT_FALLBACK_MODEL` uses `openai-compatible:`. Both stay
  on the server, and `bun run check:bundle` scans the browser build for `OPENAI_COMPATIBLE_API_KEY`.
- **Transparent fallback in `gateway.ts`:** when optional `AI_CHAT_FALLBACK_MODEL` is set, `gatewayLanguageModel` gives the
  primary model 1 attempt (`AI_TIMEOUT_MS = 15_000`, `15 s`). On any primary failure (timeout, HTTP or network error, or
  empty text), it logs one `"ai chat fallback"` warning carrying only safe metadata (primary and fallback model ids,
  failure kind, and HTTP status — never prompt, question, answer, URL, or key) and calls the fallback model with the
  normal `15 s` timeout + 1 retry (~46 s worst case instead of ~62 s).
- **Evaluation purity:** leave `AI_CHAT_FALLBACK_MODEL` unset during evaluation and benchmark runs so a single run never
  mixes outputs from two chat models.
- **Data rule:** use `openai-compatible:` only on a local machine with fake test files or documents approved for
  external AI; never set `OPENAI_COMPATIBLE_*` in Vercel Preview or Production until the Head of Technology approves the
  provider.

## Consequences

Switching primary or fallback chat models is an environment change, `runPipeline` stays unaware of fallback, worst-case
latency when falling back stays ~46 s (compared to ~31 s without fallback), and evaluation runs stay single-model when
`AI_CHAT_FALLBACK_MODEL` is unset.

Open points:

- **Q1 (Hosting & data retention):** The endpoint is a self-hosted OpenAI-compatible router forwarding chat requests to
  external Codex/LLM backends. Exact prompt retention and training guarantees must be verified and formally approved by
  the Head of Technology before enabling Preview/Production or sending restricted club data (until then, local machine
  with fake test files or approved documents only; never set in Vercel Preview or Production).
- **Q2 (Timeout choice):** Keep `AI_TIMEOUT_MS = 15_000` (15 s) per attempt (primary 1 attempt <= 15 s, fallback up to
  ~31 s, total worst case ~46 s). Verified with 10 sequential full 6-passage RAG prompts built from `fixtures/public/`
  using `SYSTEM_PROMPT` + `buildPrompt` (`2,924–3,205` chars, `832–895` tokens/call, `AI_CHAT_FALLBACK_MODEL` unset):
  `min = 1548 ms`, `p50 = 1808 ms`, `p95 = 2723 ms`, `max = 3504 ms` (well below `15,000 ms`).
