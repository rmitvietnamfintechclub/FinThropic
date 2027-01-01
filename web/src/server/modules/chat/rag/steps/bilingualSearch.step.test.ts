import { describe, it, expect, vi } from "vitest";
import { fuseSearch, parseExpansion } from "../bilingual";
import { runPipeline, bilingualSteps } from "../pipeline";
import { createBilingualSearchStep } from "./bilingualSearch.step";
import { createGenerateStep } from "./generate.step";
import { sessionStep } from "./session.step";
import { thresholdStep } from "./threshold.step";
import { checkCitationsStep } from "./checkCitations.step";

const session = { userId: "user", role: "member" as const, accessToken: "member-token" };
const query = "Khi nào nộp ngân sách?";
const expanded = {
  semantic: "When is the budget due?",
  en: "budget deadline",
  vi: "hạn ngân sách",
};
function hit(chunkId: string, score: number) {
  return {
    chunkId,
    score,
    documentId: "doc",
    documentName: "Handbook.pdf",
    text: "Due Monday.",
    page: 3,
  };
}
function setup(score: number) {
  const searchVector = vi
    .fn()
    .mockResolvedValueOnce([hit("first", score)])
    .mockResolvedValue([hit("second", 0.84)]);
  const searchBm25 = vi.fn().mockResolvedValue({ english: [], original: [] });
  const repository = vi.fn(() => ({ searchVector, searchBm25, searchKeyword: vi.fn() }));
  const embed = vi.fn().mockResolvedValue([[1]]);
  const generate = vi.fn().mockResolvedValue({ text: JSON.stringify(expanded) });
  const translate = vi.fn().mockResolvedValue("budget");
  const step = createBilingualSearchStep({
    repository,
    embedder: { embed },
    rewriter: { generate },
    translate,
    timeoutMs: 50,
  });
  const answer = vi.fn().mockResolvedValue({ text: "Monday [1]." });
  const run = (question = query, previous = "") =>
    runPipeline(
      {
        session,
        question,
        history: previous
          ? [
              { role: "user", text: previous },
              { role: "assistant", text: "secret answer" },
            ]
          : [],
      },
      [
        sessionStep,
        step,
        thresholdStep,
        createGenerateStep({ generate: answer }),
        checkCitationsStep,
      ],
    );
  return { step, run, repository, searchVector, searchBm25, embed, generate, translate, answer };
}

describe("selective bilingual retrieval", () => {
  it("keeps the original English leader and skips both translation and rewriting at the boundary", async () => {
    const t = setup(0.7);
    const ctx = await t.run("What is the budget?");
    expect(t.embed).toHaveBeenCalledTimes(1);
    expect(t.generate).not.toHaveBeenCalled();
    expect(t.translate).not.toHaveBeenCalled();
    expect(t.searchBm25).toHaveBeenCalledWith("What is the budget?", "", 20);
    expect(ctx.citations[0]).toMatchObject({ chunkId: "first", page: 3 });
  });
  it("uses both lexical lists on a strong Vietnamese prompt", async () => {
    const t = setup(0.82);
    await t.run();
    expect(t.searchBm25).toHaveBeenCalledWith("budget", query, 20);
    expect(t.generate).not.toHaveBeenCalled();
  });
  it("rewrites Vietnamese without tone marks even when the first match looks strong", async () => {
    const t = setup(0.82);
    await t.run("khi nao nop ngan sach?");
    expect(t.generate).toHaveBeenCalledTimes(1);
    expect(t.searchBm25).toHaveBeenCalledWith(expanded.en, expanded.vi, 20);
  });
  it("keeps a weak original vector and generates from the raw question using the same session", async () => {
    const t = setup(0.49);
    const result = await t.run();
    expect(t.repository).toHaveBeenCalledTimes(1);
    expect(t.repository).toHaveBeenCalledWith(
      expect.objectContaining({ session, accessLevel: "member" }),
    );
    expect(t.embed.mock.calls).toEqual([
      [[query], "query"],
      [[expanded.semantic], "query"],
    ]);
    expect(t.searchBm25).toHaveBeenCalledWith(expanded.en, expanded.vi, 20);
    expect(result.chunks.map((c) => c.chunkId)).toEqual(["first", "second"]);
    expect(result.searchQuestion).toBe(expanded.semantic);
    expect(t.answer.mock.calls[0][0].prompt).toContain(`<question>${query}</question>`);
    expect(t.generate).toHaveBeenCalledTimes(1);
  });
  it("lets the rewrite lead for a question of up to three words, not for a longer one", async () => {
    const order = async (question: string) => {
      const t = setup(0.6);
      const originals = [hit("a", 0.6), hit("b", 0.59)];
      const rewritten = [hit("x", 0.8), hit("y", 0.79)];
      t.searchVector.mockReset().mockResolvedValueOnce(originals).mockResolvedValueOnce(rewritten);
      const result = await runPipeline({ session, question, history: [] }, [sessionStep, t.step]);
      return result.chunks.map((c) => c.chunkId);
    };
    expect(await order("budget ?")).toEqual(["x", "y", "a", "b"]);
    expect(await order("hạn ngân sách")).toEqual(["x", "y", "a", "b"]);
    expect(await order("khi nào nộp ngân sách")).toEqual(["a", "b", "x", "y"]);
  });
  it("keeps the only relevant rewrite hit in the prompt when six weak originals outrank it", async () => {
    const t = setup(0.49);
    const originals = Array.from({ length: 20 }, (_, i) => hit(String(i), 0.49 - i * 0.01));
    const relevant = { ...hit("alternate", 0.5), text: "The budget deadline is Monday." };
    t.searchVector.mockReset().mockResolvedValueOnce(originals).mockResolvedValueOnce([relevant]);
    const result = await t.run();
    expect(result.vectorMatches).toHaveLength(21);
    expect(result.chunks).toHaveLength(6);
    expect(result.chunks[0]).toEqual(originals[0]);
    expect(t.answer.mock.calls[0][0].prompt).toContain(relevant.text);
    // When the original leader is pinned sixth, the rewrite takes fifth instead.
    const crowded = fuseSearch(originals, [relevant, ...originals.slice(1)], [], [], "rewritten");
    expect(crowded.slice(-2)).toEqual([relevant, originals[0]]);
  });
  it("starts the original embedding and the follow-up rewrite with the recent turn, keeping prior answers out of the answer prompt", async () => {
    const t = setup(0.9);
    let release!: (vectors: number[][]) => void;
    t.embed.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const task = t.run("When?", "Budget <rules>");
    await vi.waitFor(() => expect(t.generate).toHaveBeenCalledTimes(1));
    expect(t.embed).toHaveBeenCalledWith(["When?"], "query");
    expect(t.generate.mock.calls[0][0].prompt).toContain("Budget &lt;rules&gt;");
    expect(t.generate.mock.calls[0][0].prompt).toContain(
      '<turn role="assistant">secret answer</turn>',
    );
    release([[1]]);
    await task;
    expect(t.answer.mock.calls[0][0].prompt).toContain("<previous>Budget &lt;rules&gt;</previous>");
    expect(t.answer.mock.calls[0][0].prompt).not.toContain("secret answer");
    expect(t.searchVector).toHaveBeenCalledTimes(2);
  });
  it("fails closed before any call without a session", async () => {
    const t = setup(0.8);
    await expect(
      runPipeline({ question: query, history: [] }, [sessionStep, t.step]),
    ).rejects.toThrow("session");
    expect(t.repository).not.toHaveBeenCalled();
    expect(t.embed).not.toHaveBeenCalled();
  });
  it("does not buy a rewrite for an empty visible corpus", async () => {
    const t = setup(0.8);
    t.searchVector.mockReset().mockResolvedValue([]);
    expect((await t.run()).outcome).toBe("not_available");
    expect(t.generate).not.toHaveBeenCalled();
    expect(t.answer).not.toHaveBeenCalled();
  });
  it.each(["timeout", "invalid", "second vector", "lexical"])(
    "returns to the original on %s failure",
    async (failure) => {
      const t = setup(0.6);
      if (failure === "timeout") t.generate.mockImplementation(() => new Promise(() => {}));
      if (failure === "invalid") t.generate.mockResolvedValue({ text: "not JSON" });
      if (failure === "second vector")
        t.embed.mockResolvedValueOnce([[1]]).mockRejectedValueOnce(new Error("offline"));
      if (failure === "lexical") t.searchBm25.mockRejectedValue(new Error("offline"));
      const result = await t.run();
      expect(result.citations[0].chunkId).toBe("first");
      expect(t.generate).toHaveBeenCalledTimes(1);
      expect(t.answer).toHaveBeenCalledTimes(1);
    },
  );
  it("cannot pass the relevance threshold on lexical rank or regenerate on refusal", async () => {
    const t = setup(0.3);
    t.generate.mockRejectedValue(new Error("failed"));
    t.searchBm25.mockResolvedValue({ english: [{ chunkId: "x", keywordRank: 100 }], original: [] });
    expect((await t.run()).outcome).toBe("not_available");
    expect(t.answer).not.toHaveBeenCalled();
    expect(bilingualSteps.map((s) => s.name)).toEqual([
      "session",
      "bilingualSearch",
      "rerank",
      "threshold",
      "generate",
      "checkCitations",
      "stream",
    ]);
  });
  it.each([
    ["KPI-7 deadline", "When is KPI-8 due?"],
    ["Budget in 2026", "Budget in 2027?"],
    ["bao nhieu bn", "how many billions?"],
    ["one million", "one billion"],
    ["hello", "<tag>"],
    ["what", "a\nb"],
  ])("rejects unsafe expansion for %s", (source, semantic) => {
    expect(parseExpansion(JSON.stringify({ ...expanded, semantic }), source)).toBeNull();
  });
  it("uses 51/29/15/5 with k=20, one vote per arm, and protects the original leader", () => {
    const originals = Array.from({ length: 20 }, (_, i) => hit(String(i), 0.9 - i * 0.01));
    const reversed = [...originals].reverse();
    const lex = reversed.map(({ chunkId, documentName, text, page }) => ({
      chunkId,
      documentName,
      text,
      page,
      keywordRank: 999,
    }));
    const result = fuseSearch(originals, reversed, lex, lex, "rewritten");
    const expected = originals
      .map(({ chunkId }, i) => ({ chunkId, rank: 51 / (21 + i) + 49 / (40 - i) }))
      .sort((a, b) => b.rank - a.rank);
    expect(result.map((x) => x.chunkId)).toEqual(expected.slice(0, 6).map((x) => x.chunkId));
    const other = originals.slice(1, 12);
    const keywords = other.map((x) => ({ ...x, keywordRank: 1 }));
    const crowded = fuseSearch(originals, other, keywords, keywords, "rewritten");
    expect(crowded[5].chunkId).toBe("0");
    expect(fuseSearch(originals, [], keywords, keywords, "bilingual")[0].chunkId).toBe("0");
    expect(fuseSearch(originals, [other[0], other[0]], [], [], "rewritten")).toEqual(
      fuseSearch(originals, [other[0]], [], [], "rewritten"),
    );
  });

  it("logs ran and outcome for bilingual rewrite without exposing conversation prose", async () => {
    const originalLogLevel = process.env.LOG_LEVEL;
    process.env.LOG_LEVEL = "info";
    const infoSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const tUsed = setup(0.49);
      await tUsed.run("When is it due?", "Secret club budget question");
      const usedLog = infoSpy.mock.calls
        .map((call) => JSON.parse(String(call[0])))
        .find((entry) => entry.message === "chat.bilingual_rewrite");
      expect(usedLog).toMatchObject({
        message: "chat.bilingual_rewrite",
        ran: true,
        outcome: "used",
      });
      expect(JSON.stringify(usedLog)).not.toContain("Secret club budget");
      expect(JSON.stringify(usedLog)).not.toContain("secret answer");

      const tFallback = setup(0.49);
      tFallback.generate.mockRejectedValueOnce(new Error("gateway down"));
      await tFallback.run("And the fee?", "Secret fee question");
      const fallbackLog = warnSpy.mock.calls
        .map((call) => JSON.parse(String(call[0])))
        .find((entry) => entry.message === "chat.bilingual_rewrite_fallback");
      expect(fallbackLog).toMatchObject({
        message: "chat.bilingual_rewrite_fallback",
        ran: true,
        outcome: "fallback",
      });
      expect(JSON.stringify(fallbackLog)).not.toContain("Secret fee");
      expect(JSON.stringify(fallbackLog)).not.toContain("secret answer");
    } finally {
      vi.restoreAllMocks();
      if (originalLogLevel === undefined) {
        delete process.env.LOG_LEVEL;
      } else {
        process.env.LOG_LEVEL = originalLogLevel;
      }
    }
  });

  it("allows clarification numbers from assistant answers while ignoring citation markers", async () => {
    const t = setup(0.49);
    t.generate.mockResolvedValueOnce({
      text: JSON.stringify({
        semantic: "What is the 7 day receipt rule?",
        en: "7 day receipt rule",
        vi: "quy dinh bien lai 7 ngay",
      }),
    });
    await runPipeline(
      {
        session,
        question: "là sao",
        history: [
          { role: "user", text: "What about expenses?" },
          { role: "assistant", text: "Submit receipts within 7 days [1]." },
        ],
      },
      [
        sessionStep,
        t.step,
        thresholdStep,
        createGenerateStep({ generate: t.answer }),
        checkCitationsStep,
      ],
    );
    expect(t.embed.mock.calls[1]).toEqual([["What is the 7 day receipt rule?"], "query"]);
  });

  it("logs skipped without prose on strong standalone queries and aborts follow-up timer on empty corpus", async () => {
    const originalLogLevel = process.env.LOG_LEVEL;
    process.env.LOG_LEVEL = "info";
    const infoSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const tSkipped = setup(0.8);
      await tSkipped.run("What is the budget?", "");
      const skippedLog = infoSpy.mock.calls
        .map((call) => JSON.parse(String(call[0])))
        .find((entry) => entry.message === "chat.bilingual_rewrite");
      expect(skippedLog).toMatchObject({
        message: "chat.bilingual_rewrite",
        ran: false,
        outcome: "skipped",
        historyMessages: 0,
      });

      infoSpy.mockClear();
      vi.useFakeTimers();
      const tEmptyCorpus = setup(0.8);
      tEmptyCorpus.searchVector.mockReset().mockResolvedValue([]);
      tEmptyCorpus.generate.mockImplementation(() => new Promise(() => {}));

      const result = await tEmptyCorpus.run("là sao", "Secret question");
      expect(result.outcome).toBe("not_available");
      expect(vi.getTimerCount()).toBe(0);
      const emptyLog = infoSpy.mock.calls
        .map((call) => JSON.parse(String(call[0])))
        .find((entry) => entry.message === "chat.bilingual_rewrite");
      expect(emptyLog).toMatchObject({
        message: "chat.bilingual_rewrite",
        ran: true,
        outcome: "skipped",
        historyMessages: 2,
      });
      expect(JSON.stringify(emptyLog)).not.toContain("Secret question");
      expect(JSON.stringify(emptyLog)).not.toContain("Handbook.pdf");
      expect(JSON.stringify(emptyLog)).not.toContain("Due Monday.");
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
      if (originalLogLevel === undefined) {
        delete process.env.LOG_LEVEL;
      } else {
        process.env.LOG_LEVEL = originalLogLevel;
      }
    }
  });

  it("logs timeout and invalid fallback outcomes cleanly", async () => {
    const originalLogLevel = process.env.LOG_LEVEL;
    process.env.LOG_LEVEL = "info";
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const tTimeout = setup(0.49);
      tTimeout.generate.mockImplementation(() => new Promise(() => {}));
      await tTimeout.run("When is it due?");
      const timeoutLog = warnSpy.mock.calls
        .map((call) => JSON.parse(String(call[0])))
        .find((entry) => entry.message === "chat.bilingual_rewrite_fallback");
      expect(timeoutLog).toMatchObject({
        message: "chat.bilingual_rewrite_fallback",
        ran: true,
        outcome: "timeout",
        reason: "timeout",
      });

      warnSpy.mockClear();
      const tInvalid = setup(0.49);
      tInvalid.generate.mockResolvedValueOnce({ text: "not json" });
      await tInvalid.run("When is it due?");
      const invalidLog = warnSpy.mock.calls
        .map((call) => JSON.parse(String(call[0])))
        .find((entry) => entry.message === "chat.bilingual_rewrite_fallback");
      expect(invalidLog).toMatchObject({
        message: "chat.bilingual_rewrite_fallback",
        ran: true,
        outcome: "fallback",
        reason: "invalid",
      });
    } finally {
      vi.restoreAllMocks();
      if (originalLogLevel === undefined) {
        delete process.env.LOG_LEVEL;
      } else {
        process.env.LOG_LEVEL = originalLogLevel;
      }
    }
  });

  it("caps multi-turn history at REWRITE_HISTORY_TURNS and avoids rejecting follow-ups over prior turns' numbers or units", async () => {
    const t = setup(0.8);
    t.generate.mockResolvedValueOnce({
      text: JSON.stringify({
        semantic: "When are club refunds paid out?",
        en: "club refunds paid out",
        vi: "hoan tien cau lac bo khi nao",
      }),
    });

    const fourTurns = [
      { role: "user" as const, text: "Turn 1 oldest with 999?" },
      { role: "assistant" as const, text: "Turn 1 reply." },
      { role: "user" as const, text: "What about KPI-7 and 200,000 VND?" },
      { role: "assistant" as const, text: "Expenses need approval [1]." },
      { role: "user" as const, text: "Is the ticket 120 nghin?" },
      { role: "assistant" as const, text: "Yes, 120 nghìn VND [2]." },
      { role: "user" as const, text: "What about workshops?" },
      { role: "assistant" as const, text: "They meet on Fridays [3]." },
    ];

    await runPipeline(
      {
        session,
        question: "When are refunds paid out?",
        history: fourTurns,
      },
      [
        sessionStep,
        t.step,
        thresholdStep,
        createGenerateStep({ generate: t.answer }),
        checkCitationsStep,
      ],
    );

    const prompt = t.generate.mock.calls[0][0].prompt;
    expect(prompt).not.toContain("Turn 1 oldest");
    expect(prompt).toContain("KPI-7");
    expect(prompt).toContain("Yes, 120 nghìn VND [2].");
    expect(t.embed.mock.calls[1]).toEqual([["When are club refunds paid out?"], "query"]);
  });
});
