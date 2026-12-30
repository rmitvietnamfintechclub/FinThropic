import { APICallError } from "ai";
import type { MockEmbeddingModelV4, MockLanguageModelV4 } from "ai/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AI_ATTEMPTS,
  AI_RETRY_DELAY_MS,
  AI_TIMEOUT_MS,
  EMBEDDING_DIMENSIONS,
} from "../constants/gateway.constants";
import type { AiCall } from "../callObserver";
import type { ProviderError as ProviderErrorClass } from "../errors";
import type * as GatewayModule from "./gateway";

// The providers are replaced by the AI SDK's mock models, so the real registry, embedMany and generateText run
// with no network and no real key.
const mocks = vi.hoisted(() => {
  const makeBucket = () => ({
    doEmbed: vi.fn(),
    doGenerate: vi.fn(),
    doStream: vi.fn(),
    settings: [] as unknown[],
    embeddingModelIds: [] as string[],
    languageModelIds: [] as string[],
  });

  type Bucket = ReturnType<typeof makeBucket>;
  interface MockModels {
    MockEmbeddingModelV4: typeof MockEmbeddingModelV4;
    MockLanguageModelV4: typeof MockLanguageModelV4;
  }

  const createProvider = (
    bucket: Bucket,
    { MockEmbeddingModelV4, MockLanguageModelV4 }: MockModels,
  ) => {
    return (settings: unknown) => {
      bucket.settings.push(settings);
      return {
        specificationVersion: "v4" as const,
        embeddingModel: (modelId: string) => {
          bucket.embeddingModelIds.push(modelId);
          return new MockEmbeddingModelV4({
            modelId,
            maxEmbeddingsPerCall: 100,
            doEmbed: bucket.doEmbed,
          });
        },
        languageModel: (modelId: string) => {
          bucket.languageModelIds.push(modelId);
          return new MockLanguageModelV4({
            modelId,
            doGenerate: bucket.doGenerate,
            doStream: bucket.doStream,
          });
        },
      };
    };
  };

  return {
    google: makeBucket(),
    compat: makeBucket(),
    getEnv: vi.fn(),
    createProvider,
  };
});

vi.mock("@ai-sdk/google", async () => ({
  createGoogle: mocks.createProvider(mocks.google, await import("ai/test")),
}));

vi.mock("@ai-sdk/openai-compatible", async () => ({
  createOpenAICompatible: mocks.createProvider(mocks.compat, await import("ai/test")),
}));

const FAKE_KEY = "fake-gemini-key-for-tests";
const FAKE_COMPAT_URL = "https://compat.test/v1";
const FAKE_COMPAT_KEY = "fake-compat-key-for-tests";

const googleOnlyEnv = {
  GEMINI_API_KEY: FAKE_KEY,
  AI_EMBEDDING_MODEL: "google:gemini-embedding-001",
  AI_CHAT_MODEL: "google:gemini-3.5-flash-lite",
  AI_CHAT_FALLBACK_MODEL: undefined as string | undefined,
  AI_REWRITE_MODEL: "google:gemini-3.1-flash-lite",
  AI_RERANK_MODEL: "google:gemini-3.5-flash-lite",
  OPENAI_COMPATIBLE_BASE_URL: undefined as string | undefined,
  OPENAI_COMPATIBLE_API_KEY: undefined as string | undefined,
};

const compatWithFallbackEnv = {
  GEMINI_API_KEY: FAKE_KEY,
  AI_EMBEDDING_MODEL: "google:gemini-embedding-001",
  AI_CHAT_MODEL: "openai-compatible:llama-3.3-70b-versatile",
  AI_CHAT_FALLBACK_MODEL: "google:gemini-3.5-flash-lite",
  AI_REWRITE_MODEL: "google:gemini-3.1-flash-lite",
  AI_RERANK_MODEL: "google:gemini-3.5-flash-lite",
  OPENAI_COMPATIBLE_BASE_URL: FAKE_COMPAT_URL,
  OPENAI_COMPATIBLE_API_KEY: FAKE_COMPAT_KEY,
};

vi.mock("@/server/config/env", () => ({
  getEnv: mocks.getEnv,
}));

const QUESTION = "What is the budget request process?";
const SYSTEM = "Answer only from the club documents.";
const ANSWER = "Submit the form to the treasurer [1].";

/** A raw vector of the right size whose length is not 1, as gemini-embedding-001 returns when truncated. */
function rawVector(seed: number): number[] {
  return Array.from({ length: EMBEDDING_DIMENSIONS }, (_, index) => ((index % 13) + seed) / 10);
}

function embedResult(...vectors: number[][]) {
  return { embeddings: vectors, warnings: [] };
}

function generateResult(text: string, totalTokens: number) {
  return {
    content: [{ type: "text", text }],
    finishReason: { unified: "stop", raw: "STOP" },
    usage: {
      inputTokens: {
        total: totalTokens - 1,
        noCache: undefined,
        cacheRead: undefined,
        cacheWrite: undefined,
      },
      outputTokens: { total: 1, text: 1, reasoning: undefined },
    },
    warnings: [],
  };
}

function apiError(
  statusCode: number,
  url = "https://provider.test",
  message = `provider said no to ${QUESTION} with ${FAKE_KEY}`,
) {
  return new APICallError({
    message,
    url,
    requestBodyValues: { prompt: QUESTION },
    statusCode,
  });
}

let logSpies: { mock: { calls: unknown[][] } }[] = [];
let warnSpy: { mock: { calls: unknown[][] } };
function logged(): string {
  return logSpies.flatMap((spy) => spy.mock.calls.flat()).join("\n");
}
function warnEntries(): Record<string, unknown>[] {
  return warnSpy.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
}

let ProviderError: typeof ProviderErrorClass;
let embeddingModelInfo: typeof GatewayModule.embeddingModelInfo;
let gatewayEmbedder: typeof GatewayModule.gatewayEmbedder;
let gatewayLanguageModel: typeof GatewayModule.gatewayLanguageModel;

async function reloadGateway() {
  vi.resetModules();
  ({ ProviderError } = await import("../errors"));
  ({ embeddingModelInfo, gatewayEmbedder, gatewayLanguageModel } = await import("./gateway"));
}

beforeEach(async () => {
  for (const bucket of [mocks.google, mocks.compat]) {
    bucket.doEmbed.mockReset();
    bucket.doGenerate.mockReset();
    bucket.settings.length = 0;
    bucket.embeddingModelIds.length = 0;
    bucket.languageModelIds.length = 0;
  }
  mocks.getEnv.mockReset();
  mocks.getEnv.mockReturnValue(googleOnlyEnv);
  logSpies = (["log", "warn", "error"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => {}),
  );
  warnSpy = logSpies[1];
  await reloadGateway();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("gateway registry", () => {
  it("resolves the provider:model strings from the environment and passes the key", async () => {
    mocks.google.doEmbed.mockResolvedValue(embedResult(rawVector(1)));
    mocks.google.doGenerate.mockResolvedValue(generateResult("ok", 2));

    await gatewayEmbedder.embed([QUESTION], "query");
    await gatewayLanguageModel.generate({ system: SYSTEM, prompt: QUESTION });

    expect(mocks.google.embeddingModelIds).toContain("gemini-embedding-001");
    expect(mocks.google.languageModelIds).toContain("gemini-3.5-flash-lite");
    expect(mocks.google.settings).toContainEqual(expect.objectContaining({ apiKey: FAKE_KEY }));
  });

  it("omits openai-compatible from the registry when its env vars are unset and registers it when set (TC1, TC4)", async () => {
    mocks.google.doGenerate.mockResolvedValue(generateResult("ok", 2));

    await gatewayLanguageModel.generate({ system: SYSTEM, prompt: QUESTION });

    expect(mocks.compat.settings).toHaveLength(0);

    mocks.getEnv.mockReturnValue(compatWithFallbackEnv);
    await reloadGateway();
    mocks.compat.doGenerate.mockResolvedValue(generateResult("ok", 2));

    await gatewayLanguageModel.generate({ system: SYSTEM, prompt: QUESTION });

    expect(mocks.compat.settings).toEqual([
      {
        name: "openai-compatible",
        baseURL: FAKE_COMPAT_URL,
        apiKey: FAKE_COMPAT_KEY,
      },
    ]);
    expect(mocks.compat.languageModelIds).toContain("llama-3.3-70b-versatile");
  });

  it("exposes the embedding model id and size for the eval cache", () => {
    expect(embeddingModelInfo()).toEqual({
      model: "google:gemini-embedding-001",
      dimensions: EMBEDDING_DIMENSIONS,
    });
  });
});

describe("gatewayEmbedder", () => {
  it("returns one unit-length vector of 768 numbers per text", async () => {
    mocks.google.doEmbed.mockResolvedValue(embedResult(rawVector(1), rawVector(2)));

    const vectors = await gatewayEmbedder.embed(["first chunk", "second chunk"], "document");

    expect(vectors).toHaveLength(2);
    for (const vector of vectors) {
      expect(vector).toHaveLength(EMBEDDING_DIMENSIONS);
      expect(Math.hypot(...vector)).toBeCloseTo(1, 10);
    }
  });

  it.each([
    ["query", "RETRIEVAL_QUERY"],
    ["document", "RETRIEVAL_DOCUMENT"],
  ] as const)("sends task type %s as %s with 768 dimensions", async (task, taskType) => {
    mocks.google.doEmbed.mockResolvedValue(embedResult(rawVector(1)));

    await gatewayEmbedder.embed([QUESTION], task);

    expect(mocks.google.doEmbed).toHaveBeenCalledWith(
      expect.objectContaining({
        values: [QUESTION],
        dimensions: EMBEDDING_DIMENSIONS,
        providerOptions: { google: { taskType } },
      }),
    );
  });

  it("makes no call for an empty list", async () => {
    expect(await gatewayEmbedder.embed([], "query")).toEqual([]);
    expect(mocks.google.doEmbed).not.toHaveBeenCalled();
  });

  it("throws ProviderError('timeout') after one retry when the provider hangs", async () => {
    vi.useFakeTimers();
    mocks.google.doEmbed.mockReturnValue(new Promise(() => {}));

    const result = gatewayEmbedder.embed([QUESTION], "query");
    const assertion = expect(result).rejects.toMatchObject({
      name: "ProviderError",
      kind: "timeout",
    });
    await vi.advanceTimersByTimeAsync(AI_TIMEOUT_MS * AI_ATTEMPTS);
    await assertion;

    expect(mocks.google.doEmbed).toHaveBeenCalledTimes(AI_ATTEMPTS);
    const signals = mocks.google.doEmbed.mock.calls.map(([options]) => options.abortSignal);
    expect(signals.every((signal: AbortSignal) => signal.aborted)).toBe(true);
  });

  it("retries right after a timeout, with no extra wait", async () => {
    vi.useFakeTimers();
    mocks.google.doEmbed
      .mockReturnValueOnce(new Promise(() => {}))
      .mockResolvedValueOnce(embedResult(rawVector(3)));

    const result = gatewayEmbedder.embed([QUESTION], "query");
    await vi.advanceTimersByTimeAsync(AI_TIMEOUT_MS);

    expect(mocks.google.doEmbed).toHaveBeenCalledTimes(2);
    expect(await result).toHaveLength(1);
  });

  it.each([429, 503])(
    "waits AI_RETRY_DELAY_MS after a %i, then succeeds on the retry",
    async (status) => {
      vi.useFakeTimers();
      mocks.google.doEmbed
        .mockRejectedValueOnce(apiError(status))
        .mockResolvedValueOnce(embedResult(rawVector(3)));

      const result = gatewayEmbedder.embed([QUESTION], "query");
      await vi.advanceTimersByTimeAsync(AI_RETRY_DELAY_MS - 1);
      expect(mocks.google.doEmbed).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);

      expect(mocks.google.doEmbed).toHaveBeenCalledTimes(2);
      expect(await result).toHaveLength(1);
    },
  );

  it.each([
    ["a vector of the wrong size", embedResult([0.1, 0.2])],
    ["the wrong number of vectors", embedResult(rawVector(1), rawVector(2))],
  ])("throws ProviderError('failure') without a retry for %s", async (_, response) => {
    mocks.google.doEmbed.mockResolvedValue(response);

    const error = await gatewayEmbedder.embed([QUESTION], "query").catch((caught) => caught);

    expect(error).toBeInstanceOf(ProviderError);
    expect(error.kind).toBe("failure");
    expect(mocks.google.doEmbed).toHaveBeenCalledTimes(1);
  });
});

describe("gatewayLanguageModel", () => {
  it("sends the system text and the prompt, and returns text and token count", async () => {
    mocks.google.doGenerate.mockResolvedValue(generateResult("Submit the form [1].", 321));

    const answer = await gatewayLanguageModel.generate({ system: SYSTEM, prompt: QUESTION });

    expect(answer).toEqual({ text: "Submit the form [1].", tokens: 321 });
    const [options] = mocks.google.doGenerate.mock.calls[0];
    expect(options.prompt).toEqual([
      { role: "system", content: SYSTEM },
      { role: "user", content: [{ type: "text", text: QUESTION }] },
    ]);
  });

  it("throws ProviderError('timeout') after one retry when the provider hangs", async () => {
    vi.useFakeTimers();
    mocks.google.doGenerate.mockReturnValue(new Promise(() => {}));

    const result = gatewayLanguageModel.generate({ system: SYSTEM, prompt: QUESTION });
    const assertion = expect(result).rejects.toMatchObject({ kind: "timeout" });
    await vi.advanceTimersByTimeAsync(AI_TIMEOUT_MS * AI_ATTEMPTS);
    await assertion;

    expect(mocks.google.doGenerate).toHaveBeenCalledTimes(AI_ATTEMPTS);
  });

  it("does not retry an error the provider marks as not retryable", async () => {
    mocks.google.doGenerate.mockRejectedValue(apiError(400));

    const error = await gatewayLanguageModel
      .generate({ system: SYSTEM, prompt: QUESTION })
      .catch((caught) => caught);

    expect(error).toMatchObject({ name: "ProviderError", kind: "failure" });
    expect(mocks.google.doGenerate).toHaveBeenCalledTimes(1);
  });

  it("throws ProviderError('failure') after one retry and logs no prompt, question or key", async () => {
    vi.useFakeTimers();
    mocks.google.doGenerate.mockRejectedValue(apiError(500));

    const result = gatewayLanguageModel
      .generate({ system: SYSTEM, prompt: QUESTION })
      .catch((caught) => caught);
    await vi.advanceTimersByTimeAsync(AI_RETRY_DELAY_MS);
    const error = await result;

    expect(error).toBeInstanceOf(ProviderError);
    expect(error.kind).toBe("failure");
    expect(mocks.google.doGenerate).toHaveBeenCalledTimes(AI_ATTEMPTS);
    for (const secret of [QUESTION, SYSTEM, FAKE_KEY]) expect(error.message).not.toContain(secret);
    const output = logged();
    expect(output).toContain("ai call failed");
    expect(output).toContain('"status":500');
    for (const secret of [QUESTION, SYSTEM, FAKE_KEY]) expect(output).not.toContain(secret);
  });

  it("logs the class name of a non-HTTP failure, never its message", async () => {
    mocks.google.doGenerate.mockRejectedValue(new TypeError(`could not read ${QUESTION}`));

    const error = await gatewayLanguageModel
      .generate({ system: SYSTEM, prompt: QUESTION })
      .catch((caught) => caught);

    expect(error).toMatchObject({ name: "ProviderError", kind: "failure" });
    expect(mocks.google.doGenerate).toHaveBeenCalledTimes(1);
    const output = logged();
    expect(output).toContain('"error":"TypeError"');
    expect(output).not.toContain(QUESTION);
  });

  it("throws ProviderError('failure') without retry when text is empty", async () => {
    mocks.google.doGenerate.mockResolvedValue(generateResult("   ", 0));

    const error = await gatewayLanguageModel
      .generate({ system: SYSTEM, prompt: QUESTION })
      .catch((caught) => caught);

    expect(error).toMatchObject({ name: "ProviderError", kind: "failure" });
    expect(mocks.google.doGenerate).toHaveBeenCalledTimes(1);
  });
});

describe("gatewayLanguageModel with fallback", () => {
  beforeEach(async () => {
    mocks.getEnv.mockReturnValue(compatWithFallbackEnv);
    await reloadGateway();
  });

  it("returns the primary response without calling fallback or logging warnings (TC4)", async () => {
    mocks.compat.doGenerate.mockResolvedValue(generateResult(ANSWER, 140));

    const result = await gatewayLanguageModel.generate({ system: SYSTEM, prompt: QUESTION });

    expect(result).toEqual({ text: ANSWER, tokens: 140 });
    expect(mocks.compat.doGenerate).toHaveBeenCalledTimes(1);
    expect(mocks.google.doGenerate).not.toHaveBeenCalled();
    expect(logged()).toBe("");
  });

  it("falls back after 1 primary attempt on timeout and logs 1 safe warning (TC5)", async () => {
    vi.useFakeTimers();
    mocks.compat.doGenerate.mockReturnValue(new Promise(() => {}));
    mocks.google.doGenerate.mockResolvedValue(generateResult(ANSWER, 210));

    const result = gatewayLanguageModel.generate({ system: SYSTEM, prompt: QUESTION });
    await vi.advanceTimersByTimeAsync(AI_TIMEOUT_MS);

    expect(await result).toEqual({ text: ANSWER, tokens: 210 });
    expect(mocks.compat.doGenerate).toHaveBeenCalledTimes(1);
    expect(mocks.compat.doGenerate.mock.calls[0][0].abortSignal.aborted).toBe(true);
    expect(mocks.google.doGenerate).toHaveBeenCalledTimes(1);
    expect(warnEntries()).toEqual([
      expect.objectContaining({
        level: "warn",
        message: "ai chat fallback",
        primaryModel: compatWithFallbackEnv.AI_CHAT_MODEL,
        fallbackModel: compatWithFallbackEnv.AI_CHAT_FALLBACK_MODEL,
        kind: "timeout",
      }),
    ]);
    expect("status" in warnEntries()[0]).toBe(false);
    expect("error" in warnEntries()[0]).toBe(false);
    expect(logged()).not.toContain("ai call failed");
  });

  it.each([
    [503, "HTTP 503"],
    [401, "HTTP 401"],
  ])(
    "falls back after 1 primary attempt on %i (%s) without retry delay and logs status (TC5)",
    async (statusCode) => {
      mocks.compat.doGenerate.mockRejectedValue(apiError(statusCode, FAKE_COMPAT_URL));
      mocks.google.doGenerate.mockResolvedValue(generateResult(ANSWER, 180));

      const result = await gatewayLanguageModel.generate({ system: SYSTEM, prompt: QUESTION });

      expect(result).toEqual({ text: ANSWER, tokens: 180 });
      expect(mocks.compat.doGenerate).toHaveBeenCalledTimes(1);
      expect(mocks.google.doGenerate).toHaveBeenCalledTimes(1);
      expect(warnEntries()).toEqual([
        expect.objectContaining({
          level: "warn",
          message: "ai chat fallback",
          primaryModel: compatWithFallbackEnv.AI_CHAT_MODEL,
          fallbackModel: compatWithFallbackEnv.AI_CHAT_FALLBACK_MODEL,
          kind: "failure",
          status: statusCode,
          error: "AI_APICallError",
        }),
      ]);
      expect(logged()).not.toContain("ai call failed");
    },
  );

  it("falls back after 1 primary attempt on network error (TC5)", async () => {
    mocks.compat.doGenerate.mockRejectedValue(new TypeError(`network failed for ${QUESTION}`));
    mocks.google.doGenerate.mockResolvedValue(generateResult(ANSWER, 190));

    const result = await gatewayLanguageModel.generate({ system: SYSTEM, prompt: QUESTION });

    expect(result).toEqual({ text: ANSWER, tokens: 190 });
    expect(mocks.compat.doGenerate).toHaveBeenCalledTimes(1);
    expect(mocks.google.doGenerate).toHaveBeenCalledTimes(1);
    expect(warnEntries()).toEqual([
      expect.objectContaining({
        level: "warn",
        message: "ai chat fallback",
        primaryModel: compatWithFallbackEnv.AI_CHAT_MODEL,
        fallbackModel: compatWithFallbackEnv.AI_CHAT_FALLBACK_MODEL,
        kind: "failure",
        error: "TypeError",
      }),
    ]);
    expect("status" in warnEntries()[0]).toBe(false);
  });

  it.each(["", "   \n "])(
    "falls back after 1 primary attempt when primary returns empty text %j (TC5)",
    async (emptyText) => {
      mocks.compat.doGenerate.mockResolvedValue(generateResult(emptyText, 5));
      mocks.google.doGenerate.mockResolvedValue(generateResult(ANSWER, 195));

      const result = await gatewayLanguageModel.generate({ system: SYSTEM, prompt: QUESTION });

      expect(result).toEqual({ text: ANSWER, tokens: 195 });
      expect(mocks.compat.doGenerate).toHaveBeenCalledTimes(1);
      expect(mocks.google.doGenerate).toHaveBeenCalledTimes(1);
      expect(warnEntries()).toEqual([
        expect.objectContaining({
          level: "warn",
          message: "ai chat fallback",
          primaryModel: compatWithFallbackEnv.AI_CHAT_MODEL,
          fallbackModel: compatWithFallbackEnv.AI_CHAT_FALLBACK_MODEL,
          kind: "failure",
          error: "EmptyResponse",
        }),
      ]);
      expect("status" in warnEntries()[0]).toBe(false);
    },
  );

  it("keeps retry-with-delay on fallback after primary fails (TC5)", async () => {
    vi.useFakeTimers();
    mocks.compat.doGenerate.mockRejectedValue(apiError(503, FAKE_COMPAT_URL));
    mocks.google.doGenerate
      .mockRejectedValueOnce(apiError(503))
      .mockResolvedValueOnce(generateResult(ANSWER, 220));

    const result = gatewayLanguageModel.generate({ system: SYSTEM, prompt: QUESTION });
    await vi.advanceTimersByTimeAsync(AI_RETRY_DELAY_MS);

    expect(await result).toEqual({ text: ANSWER, tokens: 220 });
    expect(mocks.compat.doGenerate).toHaveBeenCalledTimes(1);
    expect(mocks.google.doGenerate).toHaveBeenCalledTimes(AI_ATTEMPTS);
  });

  it("keeps timeout retry on fallback after primary fails (TC5)", async () => {
    vi.useFakeTimers();
    mocks.compat.doGenerate.mockRejectedValue(apiError(503, FAKE_COMPAT_URL));
    mocks.google.doGenerate
      .mockReturnValueOnce(new Promise(() => {}))
      .mockResolvedValueOnce(generateResult(ANSWER, 230));

    const result = gatewayLanguageModel.generate({ system: SYSTEM, prompt: QUESTION });
    await vi.advanceTimersByTimeAsync(AI_TIMEOUT_MS);

    expect(await result).toEqual({ text: ANSWER, tokens: 230 });
    expect(mocks.compat.doGenerate).toHaveBeenCalledTimes(1);
    expect(mocks.google.doGenerate).toHaveBeenCalledTimes(AI_ATTEMPTS);
  });

  it("throws ProviderError('failure') when both primary and fallback fail (TC6)", async () => {
    vi.useFakeTimers();
    mocks.compat.doGenerate.mockRejectedValue(apiError(503, FAKE_COMPAT_URL));
    mocks.google.doGenerate.mockRejectedValue(apiError(503));

    const result = gatewayLanguageModel
      .generate({ system: SYSTEM, prompt: QUESTION })
      .catch((caught) => caught);
    await vi.advanceTimersByTimeAsync(AI_RETRY_DELAY_MS);
    const error = await result;

    expect(error).toBeInstanceOf(ProviderError);
    expect(error.kind).toBe("failure");
    expect(mocks.compat.doGenerate).toHaveBeenCalledTimes(1);
    expect(mocks.google.doGenerate).toHaveBeenCalledTimes(AI_ATTEMPTS);
  });

  it("throws ProviderError('timeout') when both primary and fallback hang (TC6)", async () => {
    vi.useFakeTimers();
    mocks.compat.doGenerate.mockReturnValue(new Promise(() => {}));
    mocks.google.doGenerate.mockReturnValue(new Promise(() => {}));

    const result = gatewayLanguageModel.generate({ system: SYSTEM, prompt: QUESTION });
    const assertion = expect(result).rejects.toMatchObject({
      name: "ProviderError",
      kind: "timeout",
    });
    await vi.advanceTimersByTimeAsync(AI_TIMEOUT_MS * (1 + AI_ATTEMPTS));
    await assertion;

    expect(mocks.compat.doGenerate).toHaveBeenCalledTimes(1);
    expect(mocks.google.doGenerate).toHaveBeenCalledTimes(AI_ATTEMPTS);
  });

  it("throws ProviderError('failure') when primary fails and fallback returns empty text (TC6)", async () => {
    mocks.compat.doGenerate.mockRejectedValue(apiError(503, FAKE_COMPAT_URL));
    mocks.google.doGenerate.mockResolvedValue(generateResult("", 0));

    const error = await gatewayLanguageModel
      .generate({ system: SYSTEM, prompt: QUESTION })
      .catch((caught) => caught);

    expect(error).toBeInstanceOf(ProviderError);
    expect(error.kind).toBe("failure");
    expect(mocks.compat.doGenerate).toHaveBeenCalledTimes(1);
    expect(mocks.google.doGenerate).toHaveBeenCalledTimes(1);
  });

  it("does not retry when fallback returns a non-retryable 400 error (TC6)", async () => {
    mocks.compat.doGenerate.mockRejectedValue(apiError(503, FAKE_COMPAT_URL));
    mocks.google.doGenerate.mockRejectedValue(apiError(400));

    const error = await gatewayLanguageModel
      .generate({ system: SYSTEM, prompt: QUESTION })
      .catch((caught) => caught);

    expect(error).toBeInstanceOf(ProviderError);
    expect(error.kind).toBe("failure");
    expect(mocks.compat.doGenerate).toHaveBeenCalledTimes(1);
    expect(mocks.google.doGenerate).toHaveBeenCalledTimes(1);
  });

  it("never logs prompt, system prompt, answer, endpoint URL or keys on fallback or total failure (TC7)", async () => {
    vi.useFakeTimers();
    const leakyPrimaryMsg = `${QUESTION} ${SYSTEM} ${ANSWER} ${FAKE_COMPAT_URL} ${FAKE_KEY} ${FAKE_COMPAT_KEY}`;
    const leakyFallbackMsg = `${QUESTION} ${SYSTEM} ${ANSWER} ${FAKE_COMPAT_URL} ${FAKE_KEY} ${FAKE_COMPAT_KEY}`;
    const secrets = [QUESTION, SYSTEM, ANSWER, FAKE_COMPAT_URL, FAKE_KEY, FAKE_COMPAT_KEY];

    mocks.compat.doGenerate.mockRejectedValueOnce(apiError(503, FAKE_COMPAT_URL, leakyPrimaryMsg));
    mocks.google.doGenerate.mockResolvedValueOnce(generateResult(ANSWER, 100));

    const okResult = await gatewayLanguageModel.generate({ system: SYSTEM, prompt: QUESTION });
    expect(okResult.text).toBe(ANSWER);
    const okLogs = logged();
    for (const secret of secrets) expect(okLogs).not.toContain(secret);

    mocks.compat.doGenerate.mockRejectedValueOnce(apiError(503, FAKE_COMPAT_URL, leakyPrimaryMsg));
    mocks.google.doGenerate.mockRejectedValue(apiError(500, FAKE_COMPAT_URL, leakyFallbackMsg));

    const failPromise = gatewayLanguageModel
      .generate({ system: SYSTEM, prompt: QUESTION })
      .catch((caught) => caught);
    await vi.advanceTimersByTimeAsync(AI_RETRY_DELAY_MS);
    const error = await failPromise;

    expect(error).toBeInstanceOf(ProviderError);
    const allLogs = logged();
    for (const secret of secrets) {
      expect(error.message).not.toContain(secret);
      expect(allLogs).not.toContain(secret);
    }
  });
});

describe("gatewayLanguageModel.stream (PBI-028.1 #405)", () => {
  function streamResult(deltas: string[], failAfter?: Error) {
    let step = 0;
    return {
      stream: new ReadableStream({
        pull(controller) {
          if (step === 0) {
            controller.enqueue({ type: "text-start", id: "t1" });
            step = 1;
            return;
          }
          const deltaIndex = step - 1;
          if (deltaIndex < deltas.length) {
            controller.enqueue({ type: "text-delta", id: "t1", delta: deltas[deltaIndex] });
            step += 1;
            return;
          }
          if (failAfter) {
            controller.error(failAfter);
            return;
          }
          controller.enqueue({ type: "text-end", id: "t1" });
          controller.enqueue({
            type: "finish",
            finishReason: { unified: "stop", raw: "STOP" },
            usage: {
              inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
              outputTokens: { total: 5, text: 5, reasoning: 0 },
            },
          });
          controller.close();
        },
      }),
    };
  }

  it("yields text deltas in order from the configured model", async () => {
    mocks.google.doStream.mockResolvedValueOnce(streamResult(["Hello ", "world [1]."]));

    const received: string[] = [];
    for await (const delta of gatewayLanguageModel.stream!({ system: SYSTEM, prompt: QUESTION })) {
      received.push(delta);
    }

    expect(received).toEqual(["Hello ", "world [1]."]);
  });

  it("falls back to AI_CHAT_FALLBACK_MODEL when primary fails before any delta is emitted", async () => {
    mocks.getEnv.mockReturnValue(compatWithFallbackEnv);
    mocks.compat.doStream.mockRejectedValueOnce(apiError(503, FAKE_COMPAT_URL));
    mocks.google.doStream.mockResolvedValueOnce(streamResult(["Fallback ", "answer [1]."]));

    const received: string[] = [];
    for await (const delta of gatewayLanguageModel.stream!({ system: SYSTEM, prompt: QUESTION })) {
      received.push(delta);
    }

    expect(received).toEqual(["Fallback ", "answer [1]."]);
    expect(mocks.compat.doStream).toHaveBeenCalledTimes(1);
    expect(mocks.google.doStream).toHaveBeenCalledTimes(1);
  });

  it("tries the same model once more when it fails before any delta and no fallback is set", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.google.doStream
      .mockRejectedValueOnce(apiError(503))
      .mockResolvedValueOnce(streamResult(["Second ", "try [1]."]));
    const received: string[] = [];
    for await (const delta of gatewayLanguageModel.stream!({ system: SYSTEM, prompt: QUESTION })) {
      received.push(delta);
    }
    expect(received).toEqual(["Second ", "try [1]."]);
    expect(mocks.google.doStream).toHaveBeenCalledTimes(2);
    warnSpy.mockRestore();
  });

  it.each([
    ["a refused request, which fails the same way again", 400, [] as string[]],
    ["an answer that already started", 503, ["Partial "]],
  ])("does not repeat the call for %s", async (_case, status, sent) => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    if (sent.length)
      mocks.google.doStream.mockResolvedValueOnce(streamResult(sent, apiError(status)));
    else mocks.google.doStream.mockRejectedValueOnce(apiError(status));
    const received: string[] = [];
    await expect(async () => {
      for await (const delta of gatewayLanguageModel.stream!({
        system: SYSTEM,
        prompt: QUESTION,
      })) {
        received.push(delta);
      }
    }).rejects.toBeInstanceOf(ProviderError);
    expect(received).toEqual(sent);
    expect(mocks.google.doStream).toHaveBeenCalledTimes(1);
    warnSpy.mockRestore();
  });

  it("never splices the fallback model if primary fails mid-stream after emitting a delta, and logs the failure", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.getEnv.mockReturnValue(compatWithFallbackEnv);
    mocks.compat.doStream.mockResolvedValueOnce(
      streamResult(["Partial "], apiError(500, FAKE_COMPAT_URL)),
    );

    const received: string[] = [];
    await expect(async () => {
      for await (const delta of gatewayLanguageModel.stream!({
        system: SYSTEM,
        prompt: QUESTION,
      })) {
        received.push(delta);
      }
    }).rejects.toBeInstanceOf(ProviderError);

    expect(received).toEqual(["Partial "]);
    expect(mocks.google.doStream).not.toHaveBeenCalled();
    expect(warnSpy.mock.calls.flat().map(String).join("\n")).toContain("ai call failed");
    warnSpy.mockRestore();
  });

  it("falls back to AI_CHAT_FALLBACK_MODEL when primary streams only whitespace", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.getEnv.mockReturnValue(compatWithFallbackEnv);
    mocks.compat.doStream.mockResolvedValueOnce(streamResult(["   ", "\n"]));
    mocks.google.doStream.mockResolvedValueOnce(streamResult(["Fallback ", "answer [1]."]));

    const received: string[] = [];
    for await (const delta of gatewayLanguageModel.stream!({ system: SYSTEM, prompt: QUESTION })) {
      received.push(delta);
    }

    expect(received).toEqual(["Fallback ", "answer [1]."]);
    expect(mocks.compat.doStream).toHaveBeenCalledTimes(1);
    expect(mocks.google.doStream).toHaveBeenCalledTimes(1);
    warnSpy.mockRestore();
  });

  it("throws ProviderError failure when the stream yields only whitespace", async () => {
    mocks.google.doStream.mockResolvedValueOnce(streamResult(["   ", "\n"]));

    const received: string[] = [];
    await expect(async () => {
      for await (const delta of gatewayLanguageModel.stream!({
        system: SYSTEM,
        prompt: QUESTION,
      })) {
        received.push(delta);
      }
    }).rejects.toMatchObject({ name: "ProviderError", kind: "failure" });
    expect(received).toEqual([]);
  });

  it("throws ProviderError failure when the provider emits an error stream part mid-answer and logs no secrets", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const leakyMsg = `${QUESTION} ${SYSTEM} ${FAKE_COMPAT_URL} ${FAKE_KEY}`;
    mocks.getEnv.mockReturnValue(compatWithFallbackEnv);
    mocks.compat.doStream.mockResolvedValueOnce({
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue({ type: "text-start", id: "t1" });
          controller.enqueue({ type: "text-delta", id: "t1", delta: "Half " });
          controller.enqueue({
            type: "error",
            error: apiError(502, FAKE_COMPAT_URL, leakyMsg),
          });
          controller.close();
        },
      }),
    });

    const received: string[] = [];
    const caught = await (async () => {
      for await (const delta of gatewayLanguageModel.stream!({
        system: SYSTEM,
        prompt: QUESTION,
      })) {
        received.push(delta);
      }
    })().catch((err) => err);

    expect(caught).toBeInstanceOf(ProviderError);
    expect(caught).toMatchObject({ name: "ProviderError", kind: "failure" });
    expect(received).toEqual(["Half "]);
    expect(mocks.google.doStream).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    const allLogs = logged();
    for (const secret of [QUESTION, SYSTEM, FAKE_COMPAT_URL, FAKE_KEY]) {
      expect(allLogs).not.toContain(secret);
    }
    errorSpy.mockRestore();
  });

  it("throws ProviderError timeout (and falls back pre-delta) when primary hangs past AI_TIMEOUT_MS", async () => {
    vi.useFakeTimers();
    mocks.getEnv.mockReturnValue(compatWithFallbackEnv);
    mocks.compat.doStream.mockReturnValueOnce(new Promise(() => {}));
    mocks.google.doStream.mockResolvedValueOnce(streamResult(["Fallback ", "ok [1]."]));

    const received: string[] = [];
    const run = (async () => {
      for await (const delta of gatewayLanguageModel.stream!({
        system: SYSTEM,
        prompt: QUESTION,
      })) {
        received.push(delta);
      }
    })();
    await vi.advanceTimersByTimeAsync(AI_TIMEOUT_MS);
    await run;

    expect(received).toEqual(["Fallback ", "ok [1]."]);
    expect(warnEntries()).toEqual([
      expect.objectContaining({
        message: "ai chat fallback",
        kind: "timeout",
      }),
    ]);
  });

  it("throws ProviderError timeout when a stream hangs mid-answer instead of returning truncated text", async () => {
    vi.useFakeTimers();
    let step = 0;
    mocks.google.doStream.mockResolvedValueOnce({
      stream: new ReadableStream({
        pull(controller) {
          if (step === 0) {
            controller.enqueue({ type: "text-start", id: "t1" });
            controller.enqueue({ type: "text-delta", id: "t1", delta: "Half answer " });
            step = 1;
            return;
          }
          return new Promise(() => {});
        },
      }),
    });

    const received: string[] = [];
    const run = (async () => {
      for await (const delta of gatewayLanguageModel.stream!({
        system: SYSTEM,
        prompt: QUESTION,
      })) {
        received.push(delta);
      }
    })().catch((err) => err);

    await vi.advanceTimersByTimeAsync(AI_TIMEOUT_MS);
    const caught = await run;

    expect(received).toEqual(["Half answer "]);
    expect(caught).toBeInstanceOf(ProviderError);
    expect(caught).toMatchObject({ name: "ProviderError", kind: "timeout" });
  });

  it("throws AbortError when the caller aborts mid-stream instead of completing with a half answer", async () => {
    const callerAbort = new AbortController();
    let step = 0;
    mocks.getEnv.mockReturnValue(compatWithFallbackEnv);
    mocks.compat.doStream.mockResolvedValueOnce({
      stream: new ReadableStream({
        pull(controller) {
          if (step === 0) {
            controller.enqueue({ type: "text-start", id: "t1" });
            controller.enqueue({ type: "text-delta", id: "t1", delta: "Half answer " });
            step = 1;
            return;
          }
          return new Promise(() => {});
        },
      }),
    });

    const received: string[] = [];
    const caught = await (async () => {
      for await (const delta of gatewayLanguageModel.stream!({
        system: SYSTEM,
        prompt: QUESTION,
        signal: callerAbort.signal,
      })) {
        received.push(delta);
        callerAbort.abort();
      }
    })().catch((err) => err);

    expect(received).toEqual(["Half answer "]);
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).name).toBe("AbortError");
    expect(mocks.google.doStream).not.toHaveBeenCalled();
  });
});

it("uses the dedicated search model once, without retrying on rate limits", async () => {
  const { gatewayQueryRewriter } = await import("./gateway");
  mocks.google.doGenerate.mockRejectedValue(apiError(429));
  await expect(
    gatewayQueryRewriter.generate({ system: SYSTEM, prompt: QUESTION }),
  ).rejects.toThrow();
  expect(mocks.google.doGenerate).toHaveBeenCalledTimes(1);
  expect(mocks.google.languageModelIds).toContain("gemini-3.1-flash-lite");
  expect(mocks.google.doGenerate.mock.calls[0][0].maxOutputTokens).toBe(256);
});

it("does not retry a failed extra query embedding", async () => {
  const { expansionEmbedder } = await import("./gateway");
  mocks.google.doEmbed.mockRejectedValue(apiError(429));
  await expect(expansionEmbedder.embed(["Alternate query"], "query")).rejects.toThrow();
  expect(mocks.google.doEmbed).toHaveBeenCalledTimes(1);
});

describe("gatewayReranker", () => {
  it("handles empty or single-passage lists without calling the provider", async () => {
    const { gatewayReranker } = await import("./gateway");
    expect(await gatewayReranker.rerank("What is the email?", [])).toEqual([]);
    expect(await gatewayReranker.rerank("What is the email?", ["only passage"])).toEqual([
      { index: 0, score: 1 },
    ]);
    expect(mocks.google.doGenerate).not.toHaveBeenCalled();
  });

  it("ranks compact top JSON best-first, fills omitted indexes, and escapes prompt markup", async () => {
    const { gatewayReranker } = await import("./gateway");
    mocks.google.doGenerate.mockResolvedValueOnce(
      generateResult(JSON.stringify({ top: [2, 0] }), 16),
    );

    const ranked = await gatewayReranker.rerank("What <email>?", [
      "blank form",
      "other rule",
      "Club email <info>",
    ]);

    expect(ranked).toEqual([
      { index: 2, score: 1 },
      { index: 0, score: 0.6667 },
      { index: 1, score: 0 },
    ]);
    expect(mocks.google.doGenerate).toHaveBeenCalledTimes(1);
    expect(mocks.google.languageModelIds).toContain("gemini-3.5-flash-lite");
    const call = mocks.google.doGenerate.mock.calls[0][0];
    expect(call.maxOutputTokens).toBe(128);
    const userPrompt = String(call.prompt[1].content[0].text);
    expect(userPrompt).toContain("<question>What &lt;email&gt;?</question>");
    expect(userPrompt).toContain('<c i="2">Club email &lt;info&gt;</c>');
  });

  it("accepts fenced JSON and rejects duplicate, out-of-range, or malformed outputs without retry", async () => {
    const { gatewayReranker } = await import("./gateway");
    mocks.google.doGenerate.mockResolvedValueOnce(
      generateResult('```json\n{"top":[1,0]}\n```', 20),
    );
    expect(await gatewayReranker.rerank("q", ["a", "b"])).toEqual([
      { index: 1, score: 1 },
      { index: 0, score: 0.6667 },
    ]);

    for (const bad of [
      "not json",
      JSON.stringify({ top: [0, 0] }),
      JSON.stringify({ top: [5] }),
      JSON.stringify({ top: [0.5] }),
      JSON.stringify({ top: ["1"] }),
      // The scored formats tried before the compact one are no longer read (ADR 0041).
      JSON.stringify([{ index: 1, score: 0.9 }]),
      JSON.stringify({ results: [{ index: 0, score: 0.9 }] }),
    ]) {
      mocks.google.doGenerate.mockResolvedValueOnce(generateResult(bad, 10));
      await expect(gatewayReranker.rerank("q", ["a", "b"])).rejects.toMatchObject({
        name: "ProviderError",
        kind: "failure",
      });
    }
  });

  it("returns an empty ranking when the model finds no fitting passage", async () => {
    const { gatewayReranker } = await import("./gateway");
    mocks.google.doGenerate.mockResolvedValueOnce(generateResult(JSON.stringify({ top: [] }), 10));
    expect(await gatewayReranker.rerank("q", ["a", "b"])).toEqual([]);
  });

  it("throws ProviderError timeout when rerank exceeds timeout without retry", async () => {
    const { createGatewayReranker } = await import("./gateway");
    const reranker = createGatewayReranker("google:gemini-3.1-flash-lite", 5);
    mocks.google.doGenerate.mockImplementationOnce(
      (_opts: unknown) =>
        new Promise((_resolve, reject) => {
          setTimeout(() => reject(new DOMException("Timed out", "TimeoutError")), 10);
        }),
    );

    await expect(reranker.rerank("q", ["a", "b"])).rejects.toMatchObject({
      name: "ProviderError",
      kind: "timeout",
    });
    expect(mocks.google.doGenerate).toHaveBeenCalledTimes(1);

    const callerAbort = new AbortController();
    callerAbort.abort();
    await expect(reranker.rerank("q", ["a", "b"], callerAbort.signal)).rejects.toThrow();
    expect(mocks.google.doGenerate).toHaveBeenCalledTimes(1);
  });
});

describe("AI call observation (ADR 0046)", () => {
  const openAiEnv = {
    ...googleOnlyEnv,
    AI_CHAT_MODEL: "openai-compatible:gpt-6-luna",
    OPENAI_COMPATIBLE_BASE_URL: "https://api.openai.com/v1",
    OPENAI_COMPATIBLE_API_KEY: FAKE_COMPAT_KEY,
  };

  async function observe(task: (gateway: typeof GatewayModule) => Promise<unknown>) {
    // The gateway was reloaded, so the observer must come from the same module registry.
    const { observeAiCalls } = await import("../callObserver");
    const gateway = await import("./gateway");
    const calls: AiCall[] = [];
    await observeAiCalls(calls, () => task(gateway).catch(() => undefined));
    return calls;
  }

  const drain = async (stream: AsyncIterable<string>) => {
    for await (const delta of stream) void delta;
  };

  function streamed(text: string) {
    const { usage, finishReason } = generateResult(text, 101);
    return {
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue({ type: "stream-start", warnings: [] });
          controller.enqueue({ type: "text-start", id: "t" });
          controller.enqueue({ type: "text-delta", id: "t", delta: text });
          controller.enqueue({ type: "text-end", id: "t" });
          controller.enqueue({ type: "finish", finishReason, usage });
          controller.close();
        },
      }),
    };
  }

  it("reports the model, status and tokens of each kind of call, and no text", async () => {
    mocks.google.doEmbed.mockResolvedValue({ ...embedResult(rawVector(1)), usage: { tokens: 7 } });
    mocks.google.doGenerate
      .mockResolvedValueOnce(generateResult(ANSWER, 21))
      .mockResolvedValueOnce(generateResult('{"top":[1,0]}', 31));
    mocks.google.doStream.mockResolvedValueOnce(streamed(ANSWER));

    const calls = await observe(async (gateway) => {
      await gateway.gatewayEmbedder.embed([QUESTION], "query");
      await gateway.gatewayQueryRewriter.generate({ system: SYSTEM, prompt: QUESTION });
      await gateway.gatewayReranker.rerank(QUESTION, [ANSWER, ANSWER, ANSWER]);
      await drain(gateway.gatewayLanguageModel.stream!({ system: SYSTEM, prompt: QUESTION }));
    });

    expect(calls).toMatchObject([
      { operation: "embed", status: "ok", inputTokens: 7 },
      { operation: "rewrite", status: "ok", inputTokens: 20, outputTokens: 1 },
      { operation: "rerank", status: "ok", inputTokens: 30, rankScores: [1, 0.6667, 0] },
      { operation: "answer", status: "ok", inputTokens: 100, outputTokens: 1 },
    ]);
    expect(JSON.stringify(calls)).not.toMatch(/budget|treasurer|club documents/);
  });

  it("keeps the tokens of a rerank whose output was unusable", async () => {
    mocks.google.doGenerate.mockResolvedValueOnce(generateResult("not json", 31));
    const calls = await observe((gateway) => gateway.gatewayReranker.rerank(QUESTION, ["a", "b"]));
    expect(calls).toMatchObject([{ status: "failed", inputTokens: 30, outputTokens: 1 }]);
  });

  it("shows the fallback model as a second answer call", async () => {
    mocks.getEnv.mockReturnValue(compatWithFallbackEnv);
    await reloadGateway();
    mocks.compat.doStream.mockRejectedValueOnce(apiError(500));
    mocks.google.doStream.mockResolvedValueOnce(streamed(ANSWER));
    const calls = await observe((gateway) =>
      drain(gateway.gatewayLanguageModel.stream!({ system: SYSTEM, prompt: QUESTION })),
    );
    expect(calls).toMatchObject([
      { operation: "answer", model: compatWithFallbackEnv.AI_CHAT_MODEL, status: "failed" },
      { operation: "answer", model: compatWithFallbackEnv.AI_CHAT_FALLBACK_MODEL, status: "ok" },
    ]);
  });

  it("asks OpenAI for stream usage only while the telemetry is on", async () => {
    mocks.compat.doGenerate.mockResolvedValue(generateResult("ok", 2));
    for (const [enabled, includeUsage] of [
      [false, undefined],
      [true, true],
    ]) {
      mocks.compat.settings.length = 0;
      mocks.getEnv.mockReturnValue({ ...openAiEnv, CHAT_TELEMETRY_ENABLED: enabled });
      await reloadGateway();
      await gatewayLanguageModel.generate({ system: SYSTEM, prompt: QUESTION });
      expect((mocks.compat.settings[0] as { includeUsage?: boolean }).includeUsage).toBe(
        includeUsage,
      );
    }
  });
});
