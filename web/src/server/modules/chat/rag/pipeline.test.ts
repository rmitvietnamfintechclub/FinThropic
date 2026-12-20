import { describe, expect, it, vi } from "vitest";
import type { Embedder, LanguageModel } from "@/server/ai/ports";
import type { SearchRepository } from "@/server/modules/documents";
import { createRagSteps, defaultSteps, runPipeline } from "./pipeline";
import { createGenerateStep } from "./steps/generate.step";
import type { RagContext, RagStep } from "./types";

describe("answering pipeline", () => {
  it("has the steps of Appendix G in order", () => {
    expect(defaultSteps.map((s) => s.name)).toEqual([
      "session",
      "rewriteFollowUp",
      "embedQuestion",
      "search",
      "mergeRrf",
      "rerank",
      "threshold",
      "generate",
      "checkCitations",
      "stream",
    ]);
  });

  it("runs every step and records its duration", async () => {
    const steps: RagStep[] = ["a", "b", "c"].map((name) => ({ name, run: async (ctx) => ctx }));
    const ctx = await runPipeline({ question: "How do I request budget?", history: [] }, steps);
    expect(Object.keys(ctx.timings)).toEqual(["a", "b", "c"]);
  });

  it("stops after a step sets the outcome to not available", async () => {
    const ran: string[] = [];
    const record = (name: string): RagStep => ({
      name,
      run: async (ctx) => {
        ran.push(name);
        return ctx;
      },
    });
    const refuse: RagStep = {
      name: "refuse",
      run: async (ctx) => ({ ...ctx, outcome: "not_available" }),
    };
    const ctx = await runPipeline({ question: "q", history: [] }, [
      record("before"),
      refuse,
      record("after"),
    ]);
    expect(ctx.outcome).toBe("not_available");
    expect(ran).toEqual(["before"]);
    expect(Object.keys(ctx.timings)).toEqual(["before", "refuse"]);
  });

  it("AC3: rejects with ProviderError timeout when generate times out, with no fallback answer", async () => {
    const timingOut: LanguageModel = {
      async generate() {
        throw new DOMException("The operation timed out.", "TimeoutError");
      },
    };
    const retrieve: RagStep = {
      name: "retrieve",
      run: async (ctx) => ({
        ...ctx,
        chunks: [{ chunkId: "c1", documentName: "Handbook.pdf", text: "t", page: 1, score: 0.9 }],
      }),
    };
    const ran: string[] = [];
    const after: RagStep = {
      name: "after",
      run: async (ctx) => {
        ran.push("after");
        return ctx;
      },
    };

    await expect(
      runPipeline({ question: "q", history: [] }, [retrieve, createGenerateStep(timingOut), after]),
    ).rejects.toMatchObject({ name: "ProviderError", kind: "timeout" });
    expect(ran).toEqual([]);
  });

  it("passes the server-verified session and derived accessLevel into getSearchRepository", async () => {
    const seenContexts: RagContext[] = [];
    const embedder: Embedder = {
      embed: vi.fn().mockResolvedValue([[0.5, 0.5]]),
    };
    const languageModel: LanguageModel = {
      generate: vi.fn().mockResolvedValue({ text: "unused" }),
    };
    const emptyRepo: SearchRepository = {
      searchVector: vi.fn().mockResolvedValue([]),
      searchKeyword: vi.fn().mockResolvedValue([]),
    };
    const steps = createRagSteps({
      embedder,
      getSearchRepository: (ctx) => {
        seenContexts.push(ctx);
        return emptyRepo;
      },
      languageModel,
    });

    const ctx = await runPipeline(
      {
        question: "What is the fee?",
        history: [],
        session: { userId: "u-member", role: "member", accessToken: "member-jwt" },
      },
      steps,
    );

    expect(ctx.outcome).toBe("not_available");
    expect(seenContexts).toHaveLength(1);
    expect(seenContexts[0]?.session).toEqual({
      userId: "u-member",
      role: "member",
      accessToken: "member-jwt",
    });
    expect(seenContexts[0]?.accessLevel).toBe("member");
  });

  it("fails closed before embedding or searching when defaultSteps runs without a session", async () => {
    await expect(runPipeline({ question: "What is the fee?", history: [] })).rejects.toThrow(
      "session",
    );
  });

  it("passes the first two turns through createRagSteps to rewriteFollowUp for question 3", async () => {
    const rewriteInputs: { system: string; prompt: string }[] = [];
    const rewriteModel: LanguageModel = {
      generate: vi.fn(async (input) => {
        rewriteInputs.push(input);
        return { text: "Phí câu lạc bộ là bao nhiêu?", tokens: 10 };
      }),
    };
    const embedder: Embedder = {
      embed: vi.fn().mockResolvedValue([[0.8, 0.6]]),
    };
    const languageModel: LanguageModel = {
      generate: vi.fn().mockResolvedValue({ text: "50,000 VND [1].", tokens: 8 }),
    };
    const searchRepo: SearchRepository = {
      searchVector: vi.fn().mockResolvedValue([
        {
          chunkId: "c1",
          documentId: "d1",
          documentName: "handbook.pdf",
          text: "50,000 VND per semester.",
          page: 1,
          score: 0.9,
        },
      ]),
      searchKeyword: vi.fn().mockResolvedValue([]),
    };

    const steps = createRagSteps({
      embedder,
      getSearchRepository: () => searchRepo,
      languageModel,
      rewriteModel,
    });

    const ctx = await runPipeline(
      {
        question: "là sao",
        history: [
          { role: "user", text: "Câu lạc bộ họp ở đâu?" },
          { role: "assistant", text: "Tại phòng B2.14 [1]." },
          { role: "user", text: "Còn phí thành viên?" },
          { role: "assistant", text: "50.000 VND sau học kỳ đầu miễn phí [2]." },
        ],
        session: { userId: "u-member", role: "member", accessToken: "member-jwt" },
      },
      steps,
    );

    expect(rewriteInputs).toHaveLength(1);
    expect(rewriteInputs[0]?.prompt).toContain('<turn role="user">Câu lạc bộ họp ở đâu?</turn>');
    expect(rewriteInputs[0]?.prompt).toContain(
      '<turn role="assistant">Tại phòng B2.14 [1].</turn>',
    );
    expect(rewriteInputs[0]?.prompt).toContain('<turn role="user">Còn phí thành viên?</turn>');
    expect(rewriteInputs[0]?.prompt).toContain(
      '<turn role="assistant">50.000 VND sau học kỳ đầu miễn phí [2].</turn>',
    );
    expect(ctx.rewritten).toBe("Phí câu lạc bộ là bao nhiêu?");
    expect(embedder.embed).toHaveBeenCalledWith(["Phí câu lạc bộ là bao nhiêu?"], "query");
  });
});
