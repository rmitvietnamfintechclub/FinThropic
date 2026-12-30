import { describe, expect, it } from "vitest";
import { readEnv } from "./env";

const valid = {
  NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
  SUPABASE_SECRET_KEY: "secret",
  GEMINI_API_KEY: "gemini",
};

const compat = {
  OPENAI_COMPATIBLE_BASE_URL: "https://compat.test/v1",
  OPENAI_COMPATIBLE_API_KEY: "fake-compat-key-for-tests",
};

describe("readEnv", () => {
  it("returns the values when all variables are set", () => {
    expect(readEnv(valid).GEMINI_API_KEY).toBe("gemini");
  });

  it("names the missing variable (PBI-001 TC4)", () => {
    expect(() => readEnv({ ...valid, GEMINI_API_KEY: undefined })).toThrow("GEMINI_API_KEY");
  });

  it("keeps the answer telemetry off unless it is switched on (ADR 0046)", () => {
    expect(readEnv(valid).CHAT_TELEMETRY_ENABLED).toBe(false);
    expect(readEnv({ ...valid, CHAT_TELEMETRY_ENABLED: "true" }).CHAT_TELEMETRY_ENABLED).toBe(true);
    expect(() => readEnv({ ...valid, CHAT_TELEMETRY_ENABLED: "yes" })).toThrow(
      "CHAT_TELEMETRY_ENABLED",
    );
  });

  it("keeps the chat API off unless it is switched on", () => {
    expect(readEnv(valid).CHAT_API_ENABLED).toBe(false);
    expect(readEnv({ ...valid, CHAT_API_ENABLED: "true" }).CHAT_API_ENABLED).toBe(true);
    expect(readEnv({ ...valid, CHAT_API_ENABLED: "false" }).CHAT_API_ENABLED).toBe(false);
  });

  it("refuses a chat API flag that is not true or false", () => {
    expect(() => readEnv({ ...valid, CHAT_API_ENABLED: "yes" })).toThrow("CHAT_API_ENABLED");
  });

  it("defaults the AI models to Google and leaves optional chat vars undefined (TC1)", () => {
    const env = readEnv(valid);
    expect(env.AI_EMBEDDING_MODEL).toBe("google:gemini-embedding-001");
    expect(env.AI_CHAT_MODEL).toBe("google:gemini-3.5-flash-lite");
    expect(env.AI_REWRITE_MODEL).toBe("google:gemini-3.1-flash-lite");
    expect(env.AI_RERANK_MODEL).toBe("google:gemini-3.5-flash-lite");
    expect(env.AI_CHAT_REASONING_EFFORT).toBeUndefined();
    expect(env.AI_CHAT_FALLBACK_MODEL).toBeUndefined();
    expect(env.OPENAI_COMPATIBLE_BASE_URL).toBeUndefined();
    expect(env.OPENAI_COMPATIBLE_API_KEY).toBeUndefined();
  });

  it("rejects a wrong step model or reasoning effort", () => {
    expect(() => readEnv({ ...valid, AI_REWRITE_MODEL: "openai:gpt-6-luna" })).toThrow(
      "AI_REWRITE_MODEL",
    );
    expect(() => readEnv({ ...valid, AI_RERANK_MODEL: "gpt-6-luna" })).toThrow("AI_RERANK_MODEL");
    expect(() => readEnv({ ...valid, AI_CHAT_REASONING_EFFORT: "max" })).toThrow(
      "AI_CHAT_REASONING_EFFORT",
    );
  });

  it("treats empty string optional chat vars as undefined (TC1)", () => {
    const env = readEnv({
      ...valid,
      AI_CHAT_FALLBACK_MODEL: "",
      AI_REWRITE_MODEL: "",
      AI_RERANK_MODEL: "",
      AI_CHAT_REASONING_EFFORT: "",
      OPENAI_COMPATIBLE_BASE_URL: "",
      OPENAI_COMPATIBLE_API_KEY: "",
    });
    expect(env.AI_EMBEDDING_MODEL).toBe("google:gemini-embedding-001");
    expect(env.AI_CHAT_MODEL).toBe("google:gemini-3.5-flash-lite");
    expect(env.AI_CHAT_FALLBACK_MODEL).toBeUndefined();
    expect(env.OPENAI_COMPATIBLE_BASE_URL).toBeUndefined();
    expect(env.OPENAI_COMPATIBLE_API_KEY).toBeUndefined();
    expect(env.AI_REWRITE_MODEL).toBe("google:gemini-3.1-flash-lite");
    expect(env.AI_RERANK_MODEL).toBe("google:gemini-3.5-flash-lite");
    expect(env.AI_CHAT_REASONING_EFFORT).toBeUndefined();
  });

  it("accepts a provider:model string for a registered provider", () => {
    expect(readEnv({ ...valid, AI_CHAT_MODEL: "google:gemini-2.5-pro" }).AI_CHAT_MODEL).toBe(
      "google:gemini-2.5-pro",
    );
    expect(
      readEnv({
        ...valid,
        AI_CHAT_MODEL: "openai-compatible:llama-3.3-70b",
        ...compat,
      }).AI_CHAT_MODEL,
    ).toBe("openai-compatible:llama-3.3-70b");
    const withCompatFallback = readEnv({
      ...valid,
      AI_CHAT_FALLBACK_MODEL: "openai-compatible:llama-3.3-70b",
      ...compat,
    });
    expect(withCompatFallback.AI_CHAT_FALLBACK_MODEL).toBe("openai-compatible:llama-3.3-70b");
    expect(
      readEnv({ ...valid, AI_CHAT_FALLBACK_MODEL: "google:gemini-2.5-flash" })
        .AI_CHAT_FALLBACK_MODEL,
    ).toBe("google:gemini-2.5-flash");
  });

  it.each([
    "openai-compatible:embed",
    "openai-compatible:text-embedding-3-small",
    "openai:text-embedding-3-small",
    "gemini-embedding-001",
    "google:",
    ":model",
    "",
    "google:gemini-embedding-001 ",
    "google: ",
    "google: gemini-embedding-001",
  ])("rejects the embedding model string %j (TC3)", (value) => {
    expect(() => readEnv({ ...valid, AI_EMBEDDING_MODEL: value })).toThrow("AI_EMBEDDING_MODEL");
  });

  it.each([
    "openai:gpt-4o",
    "llama-3.3-70b",
    "google:",
    ":model",
    "google:gemini-2.5-flash ",
    "   ",
  ])("rejects invalid AI_CHAT_FALLBACK_MODEL %j (TC2)", (value) => {
    expect(() => readEnv({ ...valid, AI_CHAT_FALLBACK_MODEL: value })).toThrow(
      "AI_CHAT_FALLBACK_MODEL",
    );
  });

  it("rejects invalid AI_CHAT_MODEL provider", () => {
    expect(() => readEnv({ ...valid, AI_CHAT_MODEL: "openai:gpt-4o" })).toThrow("AI_CHAT_MODEL");
  });

  it.each([
    ["AI_CHAT_MODEL", { AI_CHAT_MODEL: "openai-compatible:llama-3.3-70b" }],
    ["AI_CHAT_FALLBACK_MODEL", { AI_CHAT_FALLBACK_MODEL: "openai-compatible:llama-3.3-70b" }],
    ["AI_REWRITE_MODEL", { AI_REWRITE_MODEL: "openai-compatible:llama-3.3-70b" }],
    ["AI_RERANK_MODEL", { AI_RERANK_MODEL: "openai-compatible:llama-3.3-70b" }],
  ])(
    "requires OPENAI_COMPATIBLE_BASE_URL and OPENAI_COMPATIBLE_API_KEY when %s uses openai-compatible (TC2)",
    (_, modelOverride) => {
      expect(() =>
        readEnv({
          ...valid,
          ...modelOverride,
          OPENAI_COMPATIBLE_API_KEY: compat.OPENAI_COMPATIBLE_API_KEY,
        }),
      ).toThrow("OPENAI_COMPATIBLE_BASE_URL");
      expect(() =>
        readEnv({
          ...valid,
          ...modelOverride,
          OPENAI_COMPATIBLE_BASE_URL: "",
          OPENAI_COMPATIBLE_API_KEY: compat.OPENAI_COMPATIBLE_API_KEY,
        }),
      ).toThrow("OPENAI_COMPATIBLE_BASE_URL");
      expect(() =>
        readEnv({
          ...valid,
          ...modelOverride,
          OPENAI_COMPATIBLE_BASE_URL: compat.OPENAI_COMPATIBLE_BASE_URL,
        }),
      ).toThrow("OPENAI_COMPATIBLE_API_KEY");
      expect(() =>
        readEnv({
          ...valid,
          ...modelOverride,
          OPENAI_COMPATIBLE_BASE_URL: compat.OPENAI_COMPATIBLE_BASE_URL,
          OPENAI_COMPATIBLE_API_KEY: "",
        }),
      ).toThrow("OPENAI_COMPATIBLE_API_KEY");
      expect(() => readEnv({ ...valid, ...modelOverride })).toThrow(
        /OPENAI_COMPATIBLE_BASE_URL.*OPENAI_COMPATIBLE_API_KEY/,
      );
    },
  );

  it.each([
    "http://compat.example/v1",
    "ftp://compat.example/v1",
    "not-a-url",
    "https://",
    "https://compat.example/v1 ",
    " https://compat.example/v1",
  ])("rejects non-HTTPS or malformed OPENAI_COMPATIBLE_BASE_URL %j (TC2)", (url) => {
    expect(() =>
      readEnv({
        ...valid,
        AI_CHAT_MODEL: "openai-compatible:llama-3.3-70b",
        OPENAI_COMPATIBLE_BASE_URL: url,
        OPENAI_COMPATIBLE_API_KEY: compat.OPENAI_COMPATIBLE_API_KEY,
      }),
    ).toThrow("OPENAI_COMPATIBLE_BASE_URL");
  });

  it.each(["   ", "key with spaces"])(
    "rejects whitespace in OPENAI_COMPATIBLE_API_KEY %j (TC2)",
    (apiKey) => {
      expect(() =>
        readEnv({
          ...valid,
          AI_CHAT_MODEL: "openai-compatible:llama-3.3-70b",
          OPENAI_COMPATIBLE_BASE_URL: compat.OPENAI_COMPATIBLE_BASE_URL,
          OPENAI_COMPATIBLE_API_KEY: apiKey,
        }),
      ).toThrow("OPENAI_COMPATIBLE_API_KEY");
    },
  );

  it("rejects an empty secret", () => {
    expect(() => readEnv({ ...valid, SUPABASE_SECRET_KEY: "" })).toThrow("SUPABASE_SECRET_KEY");
  });
});

it("defaults to bilingual search and respects an explicit rollback", () => {
  expect(readEnv(valid).CHAT_BILINGUAL_SEARCH).toBe(true);
  expect(readEnv({ ...valid, CHAT_BILINGUAL_SEARCH: "true" }).CHAT_BILINGUAL_SEARCH).toBe(true);
  expect(readEnv({ ...valid, CHAT_BILINGUAL_SEARCH: "false" }).CHAT_BILINGUAL_SEARCH).toBe(false);
  expect(() => readEnv({ ...valid, CHAT_BILINGUAL_SEARCH: "yes" })).toThrow(
    "CHAT_BILINGUAL_SEARCH",
  );
});

it("requires paired HTTPS translator credentials", () => {
  expect(() => readEnv({ ...valid, OPUS_MT_URL: "https://example.test" })).toThrow("OPUS_MT_URL");
  expect(() =>
    readEnv({ ...valid, OPUS_MT_URL: "http://example.test", OPUS_MT_TOKEN: "fake" }),
  ).toThrow("OPUS_MT_URL");
});
