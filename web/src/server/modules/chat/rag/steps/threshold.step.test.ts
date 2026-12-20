import { afterEach, describe, expect, it, vi } from "vitest";
import type { Embedder, LanguageModel } from "@/server/ai/ports";
import type { Session } from "@/server/modules/auth";
import type { AccessLevel, ChunkMatch, SearchRepository } from "@/server/modules/documents";
import {
  FALLBACK_REPLY,
  FALLBACK_REPLY_VI,
  RELEVANCE_THRESHOLD,
} from "../../constants/chat.constants";
import { toChatAnswerDto } from "../../dtos/chat.dto";
import { DefaultChatService } from "../../services/chat.service";
import { createRagSteps, runPipeline } from "../pipeline";
import type { RagContext, RagStep } from "../types";
import { thresholdStep } from "./threshold.step";

afterEach(() => {
  vi.restoreAllMocks();
});

function contextWith(scores: number[]): RagContext {
  return {
    question: "q",
    history: [],
    chunks: scores.map((score, i) => ({
      chunkId: `c${i}`,
      documentName: "d.pdf",
      text: "t",
      page: 1,
      score,
    })),
    citations: [],
    timings: {},
  };
}

describe("threshold step", () => {
  it("returns the fallback reply when no chunk was retrieved", async () => {
    const ctx = await thresholdStep.run(contextWith([]));
    expect(ctx.outcome).toBe("not_available");
    expect(ctx.answer).toBe(FALLBACK_REPLY);
  });

  it("returns the fallback reply when the top similarity is below the threshold", async () => {
    const ctx = await thresholdStep.run(contextWith([RELEVANCE_THRESHOLD - 0.01, 0.1]));
    expect(ctx.outcome).toBe("not_available");
    expect(ctx.answer).toBe(FALLBACK_REPLY);
  });

  it("gates on the best chunk, not the first one", async () => {
    const ctx = await thresholdStep.run(contextWith([0.1, RELEVANCE_THRESHOLD]));
    expect(ctx.outcome).toBeUndefined();
    expect(ctx.answer).toBeUndefined();
  });

  it("checks ctx.vectorMatches when set, even when ctx.chunks contains lower-scoring entries", async () => {
    const ctx = await thresholdStep.run({
      ...contextWith([0.2]),
      vectorMatches: [
        { chunkId: "v1", documentName: "d.pdf", text: "t", page: 1, score: RELEVANCE_THRESHOLD },
      ],
    });
    expect(ctx.outcome).toBeUndefined();
    expect(ctx.answer).toBeUndefined();

    const below = await thresholdStep.run({
      ...contextWith([0.9]),
      vectorMatches: [
        {
          chunkId: "v2",
          documentName: "d.pdf",
          text: "t",
          page: 1,
          score: RELEVANCE_THRESHOLD - 0.01,
        },
      ],
    });
    expect(below.outcome).toBe("not_available");
    expect(below.answer).toBe(FALLBACK_REPLY);
  });

  it("TC4 (AC3): returns the Vietnamese fallback when a Vietnamese question misses the threshold", async () => {
    const withToneMarks = await thresholdStep.run({
      ...contextWith([RELEVANCE_THRESHOLD - 0.1]),
      question: "Thủ đô của nước Úc là thành phố nào?",
    });
    expect(withToneMarks.outcome).toBe("not_available");
    expect(withToneMarks.answer).toBe(FALLBACK_REPLY_VI);
    expect(withToneMarks.citations).toEqual([]);

    const informal = await thresholdStep.run({
      ...contextWith([]),
      question: "phi tham du bn tien v ad",
    });
    expect(informal.outcome).toBe("not_available");
    expect(informal.answer).toBe(FALLBACK_REPLY_VI);
    expect(informal.citations).toEqual([]);
  });
});

describe("TC2: an off-topic question", () => {
  it("returns the fallback reply and the model records zero calls", async () => {
    const calls: string[] = [];
    const recordingModel: LanguageModel = {
      async generate({ prompt }) {
        calls.push(prompt);
        return { text: "should never be used", tokens: 1 };
      },
    };
    // Stand-in for vector search over the test PDF: the nearest chunk is far from the question.
    const searchStub: RagStep = {
      name: "search",
      async run(ctx) {
        const chunk = {
          chunkId: "budget-1",
          documentName: "Finance handbook.pdf",
          text: "Budget requests go to the treasurer.",
          page: 3,
        };
        return { ...ctx, chunks: [{ ...chunk, score: 0.12 }] };
      },
    };
    const generateStub: RagStep = {
      name: "generate",
      async run(ctx) {
        const { text } = await recordingModel.generate({ system: "", prompt: ctx.question });
        return { ...ctx, answer: text, outcome: "answered" };
      },
    };

    const ctx = await runPipeline({ question: "Who won the 2018 World Cup?", history: [] }, [
      searchStub,
      thresholdStep,
      generateStub,
    ]);

    expect(ctx.answer).toBe(FALLBACK_REPLY);
    expect(ctx.outcome).toBe("not_available");
    expect(calls).toHaveLength(0);
    expect(Object.keys(ctx.timings)).toEqual(["search", "threshold"]);
  });
});

describe("PBI-017 AC1: a Member asks a question answered only in an EBMB document", () => {
  const EBMB_ONLY_CHUNK: ChunkMatch = {
    chunkId: "00000000-0000-4000-8000-00000000eb01",
    documentId: "00000000-0000-4000-8000-00000000db01",
    documentName: "EBMB Executive Reserve Charter.pdf",
    text: "Executive stipend approval code ZQ-841 requires unanimous board sign-off.",
    page: 47,
    score: 0.96,
  };

  function createSeededEbmbPipeline() {
    const seenSearches: { token: string; accessLevel: AccessLevel | undefined }[] = [];
    const generateCalls: { system: string; prompt: string }[] = [];
    let capturedCtx: RagContext | undefined;

    // Mirrors Postgres RLS in migration 0005: only EBMB/admin tokens can see EBMB-only rows.
    const tokenToLevel = new Map<string, AccessLevel>([
      ["member-jwt", "member"],
      ["ebmb-jwt", "ebmb"],
    ]);

    const embedder: Embedder = {
      async embed() {
        return [[1, 0]];
      },
    };

    const languageModel: LanguageModel = {
      async generate(input) {
        generateCalls.push(input);
        return {
          text: "Executive stipend approval code ZQ-841 requires unanimous board sign-off [1].",
          tokens: 18,
        };
      },
    };

    const steps = createRagSteps({
      embedder,
      getSearchRepository(ctx): SearchRepository {
        const token = ctx.session?.accessToken ?? "";
        seenSearches.push({ token, accessLevel: ctx.accessLevel });
        const level = tokenToLevel.get(token);
        const visible = level === "ebmb" ? [EBMB_ONLY_CHUNK] : [];
        return {
          searchVector: async () => visible,
          searchKeyword: async () =>
            visible.map((c) => ({
              chunkId: c.chunkId,
              documentId: c.documentId,
              documentName: c.documentName,
              text: c.text,
              page: c.page,
              keywordRank: 0.95,
            })),
        };
      },
      languageModel,
    });

    // Saving the turn is not this test's concern (#400): every turn "saves".
    const service = new DefaultChatService(
      async (input) => {
        capturedCtx = await runPipeline(input, steps);
        return capturedCtx;
      },
      {
        assertOwn: async () => {},
        recentHistory: async () => [],
        saveTurn: async () => "5f0c2d7e-8b1a-4c3d-9e2f-0a1b2c3d4e5f",
      },
    );

    return {
      service,
      seenSearches,
      generateCalls,
      getCapturedCtx: () => capturedCtx,
    };
  }

  it("TC1 (AC1): returns the fallback reply with nothing from the EBMB chunk in response, logs, or timings", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const { service, seenSearches, generateCalls, getCapturedCtx } = createSeededEbmbPipeline();
    const memberSession: Session = {
      userId: "u-member",
      role: "member",
      accessToken: "member-jwt",
    };

    const answer = await service.ask({
      question: "What is executive stipend approval code ZQ-841?",
      session: memberSession,
      requestId: "req-ac1-member",
    });
    const response = toChatAnswerDto(answer, "req-ac1-member");

    expect(response).toEqual({
      text: FALLBACK_REPLY,
      citations: [],
      outcome: "not_available",
      requestId: "req-ac1-member",
      conversationId: "5f0c2d7e-8b1a-4c3d-9e2f-0a1b2c3d4e5f",
    });
    expect(generateCalls).toHaveLength(0);
    expect(seenSearches).toEqual([{ token: "member-jwt", accessLevel: "member" }]);

    const capturedCtx = getCapturedCtx();
    expect(capturedCtx).toBeDefined();
    expect(capturedCtx?.chunks).toEqual([]);
    expect(capturedCtx?.vectorMatches).toEqual([]);
    expect(capturedCtx?.keywordMatches).toEqual([]);
    expect(capturedCtx?.citations).toEqual([]);
    expect(Object.keys(capturedCtx?.timings ?? {})).toEqual([
      "session",
      "rewriteFollowUp",
      "embedQuestion",
      "search",
      "mergeRrf",
      "rerank",
      "threshold",
    ]);

    const sentinelStrings = [
      EBMB_ONLY_CHUNK.text,
      "ZQ-841",
      "Executive stipend",
      EBMB_ONLY_CHUNK.documentName,
      "Reserve Charter",
      EBMB_ONLY_CHUNK.chunkId,
      EBMB_ONLY_CHUNK.documentId,
    ];
    const pageText = String(EBMB_ONLY_CHUNK.page);

    const serializedResponse = JSON.stringify(response);
    for (const sentinel of sentinelStrings) {
      expect(serializedResponse).not.toContain(sentinel);
    }
    expect(serializedResponse).not.toContain(pageText);

    const timings = capturedCtx?.timings ?? {};
    const serializedTimings = JSON.stringify(timings);
    for (const sentinel of sentinelStrings) {
      expect(serializedTimings).not.toContain(sentinel);
    }
    for (const duration of Object.values(timings)) {
      expect(typeof duration).toBe("number");
      expect(Number.isFinite(duration) && duration >= 0).toBe(true);
    }

    const logArgs = [logSpy, warnSpy, errorSpy].flatMap((spy) => spy.mock.calls.flat());
    const combinedLogs = logArgs.map((arg) => String(arg)).join("\n");
    for (const sentinel of sentinelStrings) {
      expect(combinedLogs).not.toContain(sentinel);
    }
    for (const arg of logArgs) {
      const raw = String(arg);
      if (raw.trimStart().startsWith("{")) {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        delete parsed.time;
        expect(JSON.stringify(parsed)).not.toContain(pageText);
      } else {
        expect(raw).not.toContain(pageText);
      }
    }
  });

  it("positive control: an EBMB caller gets an answer citing the same EBMB-only chunk", async () => {
    const { service, seenSearches, generateCalls } = createSeededEbmbPipeline();
    const ebmbSession: Session = {
      userId: "u-ebmb",
      role: "ebmb",
      accessToken: "ebmb-jwt",
    };

    const answer = await service.ask({
      question: "What is executive stipend approval code ZQ-841?",
      session: ebmbSession,
      requestId: "req-ac1-ebmb",
    });
    const response = toChatAnswerDto(answer, "req-ac1-ebmb");

    expect(response.outcome).toBe("answered");
    expect(response.text).toContain("ZQ-841");
    expect(response.citations).toEqual([
      {
        number: 1,
        chunkId: EBMB_ONLY_CHUNK.chunkId,
        documentName: EBMB_ONLY_CHUNK.documentName,
        page: 47,
        label: "page 47",
      },
    ]);
    expect(generateCalls).toHaveLength(1);
    expect(seenSearches).toEqual([{ token: "ebmb-jwt", accessLevel: "ebmb" }]);
  });
});
