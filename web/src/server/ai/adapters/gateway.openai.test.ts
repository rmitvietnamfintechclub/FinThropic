import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readEnv } from "@/server/config/env";
import { RERANK_SNIPPET_CHARS } from "../constants/gateway.constants";

// The real openai-compatible provider with a fake fetch, to see the exact request body OpenAI would get.
const mocks = vi.hoisted(() => ({ getEnv: vi.fn(), fetch: vi.fn() }));

vi.mock("@/server/config/env", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getEnv: mocks.getEnv,
}));

const MODEL = "openai-compatible:gpt-6-luna";
const openAiEnv = {
  NEXT_PUBLIC_SUPABASE_URL: "https://db.test",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "fake-anon",
  SUPABASE_SECRET_KEY: "fake-secret",
  GEMINI_API_KEY: "fake-gemini",
  AI_CHAT_MODEL: MODEL,
  AI_REWRITE_MODEL: MODEL,
  AI_RERANK_MODEL: MODEL,
  OPENAI_COMPATIBLE_BASE_URL: "https://api.openai.com/v1",
  OPENAI_COMPATIBLE_API_KEY: "fake-openai",
};

function reply(content: string) {
  return Response.json({
    id: "1",
    created: 1,
    model: "gpt-6-luna",
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  });
}

function sentBody(): Record<string, unknown> {
  return JSON.parse(String(mocks.fetch.mock.calls[0][1].body)) as Record<string, unknown>;
}

async function gatewayWith(overrides: Record<string, string> = {}) {
  mocks.getEnv.mockReturnValue(readEnv({ ...openAiEnv, ...overrides }));
  return import("./gateway");
}

beforeEach(() => {
  vi.resetModules();
  mocks.fetch.mockReset();
  vi.stubGlobal("fetch", mocks.fetch);
});
afterEach(() => vi.unstubAllGlobals());

it("reranks on OpenAI with no reasoning, no temperature and max_completion_tokens", async () => {
  const { gatewayReranker } = await gatewayWith();
  mocks.fetch.mockResolvedValueOnce(reply('{"top":[1,0]}'));

  const ranked = await gatewayReranker.rerank("q", ["a", "b"]);

  expect(ranked[0].index).toBe(1);
  expect(mocks.fetch.mock.calls[0][0]).toBe("https://api.openai.com/v1/chat/completions");
  const body = sentBody();
  expect(body).toMatchObject({
    model: "gpt-6-luna",
    reasoning_effort: "none",
    max_completion_tokens: 128,
  });
  expect(body).not.toHaveProperty("max_tokens");
  expect(body).not.toHaveProperty("temperature");
});

it("rewrites on OpenAI with the same settings", async () => {
  const { gatewayQueryRewriter } = await gatewayWith();
  mocks.fetch.mockResolvedValueOnce(reply("rewritten"));

  const result = await gatewayQueryRewriter.generate({ system: "s", prompt: "p" });

  expect(result.text).toBe("rewritten");
  const body = sentBody();
  expect(body).toMatchObject({ reasoning_effort: "none", max_completion_tokens: 256 });
  expect(body).not.toHaveProperty("temperature");
});

it("keeps max_tokens for another openai-compatible server", async () => {
  const { gatewayReranker } = await gatewayWith({
    OPENAI_COMPATIBLE_BASE_URL: "https://router.test/v1",
  });
  mocks.fetch.mockResolvedValueOnce(reply('{"top":[0]}'));

  await gatewayReranker.rerank("q", ["a", "b"]);

  expect(sentBody()).toMatchObject({ max_tokens: 128 });
  expect(sentBody()).not.toHaveProperty("max_completion_tokens");
});

it("sends the reasoning effort of the answer only when it is set", async () => {
  const unset = await gatewayWith();
  mocks.fetch.mockResolvedValueOnce(reply("answer"));
  await unset.gatewayLanguageModel.generate({ system: "s", prompt: "p" });
  expect(sentBody()).not.toHaveProperty("reasoning_effort");

  mocks.fetch.mockReset();
  vi.resetModules();
  const low = await gatewayWith({ AI_CHAT_REASONING_EFFORT: "low" });
  mocks.fetch.mockResolvedValueOnce(reply("answer"));
  await low.gatewayLanguageModel.generate({ system: "s", prompt: "p" });
  expect(sentBody()).toMatchObject({ reasoning_effort: "low" });
});

it("throws a ProviderError after one call when OpenAI refuses the rerank", async () => {
  const { gatewayReranker } = await gatewayWith();
  mocks.fetch.mockResolvedValueOnce(Response.json({ error: { message: "no" } }, { status: 400 }));

  await expect(gatewayReranker.rerank("q", ["a", "b"])).rejects.toMatchObject({
    name: "ProviderError",
    kind: "failure",
  });
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
});

it("never sends half an emoji when a passage is cut", async () => {
  const { gatewayReranker } = await gatewayWith();
  mocks.fetch.mockResolvedValueOnce(reply('{"top":[0]}'));

  await gatewayReranker.rerank("q", [
    `${"a".repeat(RERANK_SNIPPET_CHARS - 1)}✨🎉`,
    "b",
    `${"a".repeat(RERANK_SNIPPET_CHARS - 1)}🎉`,
  ]);

  expect(JSON.stringify(sentBody())).not.toMatch(/\\ud[89ab][0-9a-f]{2}/i);
});
