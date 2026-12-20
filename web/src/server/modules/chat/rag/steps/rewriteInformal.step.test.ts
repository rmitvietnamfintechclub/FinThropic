import { describe, expect, it, vi } from "vitest";
import type { Embedder, LanguageModel } from "@/server/ai/ports";
import type { Session } from "@/server/modules/auth";
import type { SearchRepository } from "@/server/modules/documents";
import {
  FALLBACK_REPLY,
  FALLBACK_REPLY_VI,
  RELEVANCE_THRESHOLD,
} from "../../constants/chat.constants";
import type { ChatTurn, ConversationRepository } from "../../interfaces/chat.interface";
import { DefaultChatService } from "../../services/chat.service";
import { createRagSteps, runPipeline } from "../pipeline";
import { INFORMAL_REWRITE_SYSTEM_PROMPT, rewriteInformalQuestion } from "./rewriteInformal.step";

const MEMBER_SESSION: Session = {
  userId: "u-member",
  role: "member",
  accessToken: "member-jwt",
};

const BUDGET_CHUNK = {
  chunkId: "chunk-budget-p2",
  documentId: "doc-handbook",
  documentName: "five-page-text.pdf",
  text: "Any purchase above 200,000 VND needs the treasurer to sign the request form first.",
  page: 2,
};

describe("rewriteInformalQuestion (PBI-052, #416)", () => {
  it("returns the cleaned standalone question and logs lengths only", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const model: LanguageModel = {
      async generate(input) {
        expect(input.system).toBe(INFORMAL_REWRITE_SYSTEM_PROMPT);
        expect(input.prompt).toContain("e mua do 350k");
        return {
          text: "Tôi mua đồ 350,000 VND rồi tự trả trước có xin hoàn tiền được không?",
          tokens: 30,
        };
      },
    };

    const rewritten = await rewriteInformalQuestion(
      "e mua do 350k r thi tu tra xong xin lai dc k ae",
      model,
    );

    expect(rewritten).toBe("Tôi mua đồ 350,000 VND rồi tự trả trước có xin hoàn tiền được không?");
    const logs = logSpy.mock.calls.flat().map(String).join("\n");
    expect(logs).not.toContain("350k");
    expect(logs).not.toContain("hoàn tiền");
    logSpy.mockRestore();
  });

  it("AC3: returns null without throwing on provider error, timeout, empty, markup, or unchanged reply", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const throwing: LanguageModel = {
      async generate() {
        throw new Error("provider down");
      },
    };
    await expect(rewriteInformalQuestion("clb hop o dau z", throwing)).resolves.toBeNull();

    const hanging: LanguageModel = {
      async generate() {
        return new Promise(() => {});
      },
    };
    await expect(
      rewriteInformalQuestion("clb hop o dau z", hanging, { timeoutMs: 25 }),
    ).resolves.toBeNull();

    const empty: LanguageModel = {
      async generate() {
        return { text: "   ", tokens: 0 };
      },
    };
    await expect(rewriteInformalQuestion("clb hop o dau z", empty)).resolves.toBeNull();

    const markup: LanguageModel = {
      async generate() {
        return { text: "<question>clb hop o dau</question>", tokens: 10 };
      },
    };
    await expect(rewriteInformalQuestion("clb hop o dau z", markup)).resolves.toBeNull();

    const unchanged: LanguageModel = {
      async generate() {
        return { text: "clb hop o dau z", tokens: 5 };
      },
    };
    await expect(rewriteInformalQuestion("clb hop o dau z", unchanged)).resolves.toBeNull();

    warnSpy.mockRestore();
  });
});

describe("informal first-question rewrite in RAG pipeline (PBI-052, #416)", () => {
  it("TC1 (AC1): rewrites once on a threshold miss, searches again, and answers citing five-page-text.pdf page 2", async () => {
    const embeddedTexts: string[] = [];
    const rewriteCalls: string[] = [];
    const generateCalls: string[] = [];

    const embedder: Embedder = {
      async embed(texts) {
        embeddedTexts.push(...texts);
        return texts.map((text) => (text.includes("350,000 VND") ? [1, 0] : [0, 1]));
      },
    };
    const searchRepo: SearchRepository = {
      async searchVector(embedding) {
        const score = embedding[0] === 1 ? 0.86 : RELEVANCE_THRESHOLD - 0.15;
        return [{ ...BUDGET_CHUNK, score }];
      },
      async searchKeyword() {
        return [];
      },
    };
    const rewriteModel: LanguageModel = {
      async generate(input) {
        rewriteCalls.push(input.prompt);
        return {
          text: "Mua đồ 350,000 VND có cần xin duyệt trước không?",
          tokens: 24,
        };
      },
    };
    const answerModel: LanguageModel = {
      async generate(input) {
        generateCalls.push(input.prompt);
        return {
          text: "Any purchase above 200,000 VND needs the treasurer to sign the request form first [1].",
          tokens: 25,
        };
      },
    };

    const steps = createRagSteps({
      embedder,
      getSearchRepository: () => searchRepo,
      languageModel: answerModel,
      rewriteModel,
    });

    const ctx = await runPipeline(
      {
        question: "e mua do 350k r thi tu tra xong xin lai dc k ae",
        history: [],
        session: MEMBER_SESSION,
      },
      steps,
    );

    expect(ctx.outcome).toBe("answered");
    expect(ctx.rewritten).toBe("Mua đồ 350,000 VND có cần xin duyệt trước không?");
    expect(ctx.citations).toEqual([
      {
        number: 1,
        chunkId: BUDGET_CHUNK.chunkId,
        documentName: "five-page-text.pdf",
        page: 2,
        label: "page 2",
      },
    ]);
    expect(rewriteCalls).toHaveLength(1);
    expect(generateCalls).toHaveLength(1);
    expect(embeddedTexts).toEqual([
      "e mua do 350k r thi tu tra xong xin lai dc k ae",
      "Mua đồ 350,000 VND có cần xin duyệt trước không?",
    ]);
  });

  it("AC1: returns fallback when the second search after rewrite still misses threshold", async () => {
    const rewriteCalls: string[] = [];
    const generateCalls: string[] = [];

    const steps = createRagSteps({
      embedder: {
        async embed() {
          return [[0, 1]];
        },
      },
      getSearchRepository: () => ({
        async searchVector() {
          return [{ ...BUDGET_CHUNK, score: 0.2 }];
        },
        async searchKeyword() {
          return [];
        },
      }),
      languageModel: {
        async generate(input) {
          generateCalls.push(input.prompt);
          return { text: "unused", tokens: 1 };
        },
      },
      rewriteModel: {
        async generate(input) {
          rewriteCalls.push(input.prompt);
          return { text: "Một câu hỏi khác rõ ràng hơn?", tokens: 12 };
        },
      },
    });

    const ctx = await runPipeline(
      { question: "cau hoi k lien quan j", history: [], session: MEMBER_SESSION },
      steps,
    );

    expect(ctx.outcome).toBe("not_available");
    expect(ctx.answer).toBe(FALLBACK_REPLY_VI);
    expect(rewriteCalls).toHaveLength(1);
    expect(generateCalls).toHaveLength(0);
  });

  it("TC2 (AC2): makes zero rewrite calls when the first search passes threshold and answers", async () => {
    const rewriteCalls: string[] = [];

    const steps = createRagSteps({
      embedder: {
        async embed() {
          return [[1, 0]];
        },
      },
      getSearchRepository: () => ({
        async searchVector() {
          return [{ ...BUDGET_CHUNK, score: 0.89 }];
        },
        async searchKeyword() {
          return [];
        },
      }),
      languageModel: {
        async generate() {
          return { text: "Yes, treasurer approval is required above 200,000 VND [1].", tokens: 15 };
        },
      },
      rewriteModel: {
        async generate(input) {
          rewriteCalls.push(input.prompt);
          return { text: "should not run", tokens: 5 };
        },
      },
    });

    const ctx = await runPipeline(
      {
        question: "Do I need approval for a purchase above 200,000 VND?",
        history: [],
        session: MEMBER_SESSION,
      },
      steps,
    );

    expect(ctx.outcome).toBe("answered");
    expect(ctx.rewritten).toBeUndefined();
    expect(rewriteCalls).toHaveLength(0);
  });

  it("TC3 (AC3): returns fallback without throwing when the rewrite model throws", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const steps = createRagSteps({
      embedder: {
        async embed() {
          return [[0, 1]];
        },
      },
      getSearchRepository: () => ({
        async searchVector() {
          return [{ ...BUDGET_CHUNK, score: 0.25 }];
        },
        async searchKeyword() {
          return [];
        },
      }),
      languageModel: {
        async generate() {
          throw new Error("model exploded");
        },
      },
    });

    const ctx = await runPipeline(
      { question: "e mua do 350k dc k", history: [], session: MEMBER_SESSION },
      steps,
    );

    expect(ctx.outcome).toBe("not_available");
    expect(ctx.answer).toBe(FALLBACK_REPLY_VI);
    expect(ctx.rewritten).toBeUndefined();
    warnSpy.mockRestore();
  });

  it("AC4: keeps the original typed question when saving the turn even after informal rewrite", async () => {
    const savedTurns: ChatTurn[] = [];
    const repo: ConversationRepository = {
      async assertOwn() {},
      async recentHistory() {
        return [];
      },
      async saveTurn(turn) {
        savedTurns.push(turn);
        return "5f0c2d7e-8b1a-4c3d-9e2f-0a1b2c3d4e5f";
      },
    };
    const steps = createRagSteps({
      embedder: {
        async embed(texts) {
          return texts.map((text) => (text.includes("hoàn tiền") ? [1, 0] : [0, 1]));
        },
      },
      getSearchRepository: () => ({
        async searchVector(embedding) {
          return [{ ...BUDGET_CHUNK, score: embedding[0] === 1 ? 0.88 : 0.2 }];
        },
        async searchKeyword() {
          return [];
        },
      }),
      languageModel: {
        async generate() {
          return { text: "Purchases above 200,000 VND need approval first [1].", tokens: 15 };
        },
      },
      rewriteModel: {
        async generate() {
          return { text: "Quy trình xin hoàn tiền cho giao dịch 350,000 VND là gì?", tokens: 20 };
        },
      },
    });

    const service = new DefaultChatService((input) => runPipeline(input, steps), repo);
    const original = "e mua do 350k r thi tu tra xong xin lai dc k ae";
    const answer = await service.ask({
      question: original,
      session: MEMBER_SESSION,
      requestId: "req-416-ac4",
    });

    expect(answer.outcome).toBe("answered");
    expect(savedTurns).toHaveLength(1);
    expect(savedTurns[0]?.question).toBe(original);
  });

  it("never pays for a second rewrite when rewriteFollowUp already rewrote a follow-up with history", async () => {
    const rewriteCalls: string[] = [];
    const steps = createRagSteps({
      embedder: {
        async embed() {
          return [[0, 1]];
        },
      },
      getSearchRepository: () => ({
        async searchVector() {
          return [{ ...BUDGET_CHUNK, score: 0.2 }];
        },
        async searchKeyword() {
          return [];
        },
      }),
      languageModel: {
        async generate() {
          return { text: FALLBACK_REPLY, tokens: 10 };
        },
      },
      rewriteModel: {
        async generate(input) {
          rewriteCalls.push(input.system);
          return { text: "What is the budget approval threshold?", tokens: 12 };
        },
      },
    });

    const ctx = await runPipeline(
      {
        question: "con muc tien thi sao?",
        history: [
          { role: "user", text: "How does budget approval work?" },
          { role: "assistant", text: "The treasurer signs the form." },
        ],
        session: MEMBER_SESSION,
      },
      steps,
    );

    expect(ctx.outcome).toBe("not_available");
    expect(rewriteCalls).toHaveLength(1);
  });

  it("never triggers informal rewrite on a follow-up with history even when rewriteFollowUp fails", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const rewriteCalls: string[] = [];
    const steps = createRagSteps({
      embedder: {
        async embed() {
          return [[0, 1]];
        },
      },
      getSearchRepository: () => ({
        async searchVector() {
          return [{ ...BUDGET_CHUNK, score: 0.2 }];
        },
        async searchKeyword() {
          return [];
        },
      }),
      languageModel: {
        async generate() {
          return { text: FALLBACK_REPLY, tokens: 10 };
        },
      },
      rewriteModel: {
        async generate(input) {
          rewriteCalls.push(input.system);
          throw new Error("rewrite timed out");
        },
      },
    });

    const ctx = await runPipeline(
      {
        question: "con muc tien thi sao?",
        history: [
          { role: "user", text: "How does budget approval work?" },
          { role: "assistant", text: "The treasurer signs the form." },
        ],
        session: MEMBER_SESSION,
      },
      steps,
    );

    expect(ctx.outcome).toBe("not_available");
    expect(ctx.rewritten).toBeUndefined();
    // Only rewriteFollowUp ran; threshold did not pay for a second rewrite without history.
    expect(rewriteCalls).toHaveLength(1);
    warnSpy.mockRestore();
  });

  it("Option (b): rewrites once and retries generation when first-pass generate returns fallback", async () => {
    const rewriteCalls: string[] = [];
    const generatePrompts: string[] = [];
    const steps = createRagSteps({
      embedder: {
        async embed() {
          return [[1, 0]];
        },
      },
      getSearchRepository: () => ({
        async searchVector() {
          return [{ ...BUDGET_CHUNK, score: 0.65 }];
        },
        async searchKeyword() {
          return [];
        },
      }),
      languageModel: {
        async generate(input) {
          generatePrompts.push(input.prompt);
          if (generatePrompts.length === 1) {
            return { text: FALLBACK_REPLY, tokens: 12 };
          }
          return {
            text: "Any purchase above 200,000 VND needs treasurer approval first [1].",
            tokens: 20,
          };
        },
      },
      rewriteModel: {
        async generate(input) {
          rewriteCalls.push(input.prompt);
          return { text: "Mua đồ 350,000 VND có cần thủ quỹ ký duyệt trước không?", tokens: 20 };
        },
      },
    });

    const ctx = await runPipeline(
      {
        question: "e mua do 350k r thi tu tra xong xin lai dc k ae",
        history: [],
        session: MEMBER_SESSION,
      },
      steps,
    );

    expect(ctx.outcome).toBe("answered");
    expect(ctx.rewritten).toBe("Mua đồ 350,000 VND có cần thủ quỹ ký duyệt trước không?");
    expect(ctx.informalRewriteMs).toBeGreaterThanOrEqual(0);
    expect(ctx.citations).toHaveLength(1);
    expect(rewriteCalls).toHaveLength(1);
    expect(generatePrompts).toHaveLength(2);
  });

  it("AC3: falls back cleanly when retry generation throws after a first-pass refusal", async () => {
    let generateCalls = 0;
    const steps = createRagSteps({
      embedder: {
        async embed() {
          return [[1, 0]];
        },
      },
      getSearchRepository: () => ({
        async searchVector() {
          return [{ ...BUDGET_CHUNK, score: 0.65 }];
        },
        async searchKeyword() {
          return [];
        },
      }),
      languageModel: {
        async generate() {
          generateCalls += 1;
          if (generateCalls === 1) {
            return { text: FALLBACK_REPLY, tokens: 12 };
          }
          throw new Error("transient retry failure");
        },
      },
      rewriteModel: {
        async generate() {
          return { text: "Quy trình xin hoàn tiền là gì?", tokens: 15 };
        },
      },
    });

    const ctx = await runPipeline(
      { question: "xin tien lai sao z", history: [], session: MEMBER_SESSION },
      steps,
    );

    expect(ctx.outcome).toBe("not_available");
    expect(ctx.answer).toBe(FALLBACK_REPLY_VI);
    expect(ctx.citations).toEqual([]);
    expect(generateCalls).toBe(2);
  });

  it("AC6: records informalRewriteMs even when the rewriter returns unchanged text", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const steps = createRagSteps({
      embedder: {
        async embed() {
          return [[1, 0]];
        },
      },
      getSearchRepository: () => ({
        async searchVector() {
          return [{ ...BUDGET_CHUNK, score: 0.65 }];
        },
        async searchKeyword() {
          return [];
        },
      }),
      languageModel: {
        async generate() {
          return { text: FALLBACK_REPLY, tokens: 12 };
        },
      },
      rewriteModel: {
        async generate() {
          return { text: "Who won the 2018 World Cup?", tokens: 10 };
        },
      },
    });

    const ctx = await runPipeline(
      { question: "Who won the 2018 World Cup?", history: [], session: MEMBER_SESSION },
      steps,
    );

    expect(ctx.outcome).toBe("not_available");
    expect(ctx.rewritten).toBeUndefined();
    expect(typeof ctx.informalRewriteMs).toBe("number");
    expect(ctx.informalRewriteMs).toBeGreaterThanOrEqual(0);
    warnSpy.mockRestore();
  });
});
