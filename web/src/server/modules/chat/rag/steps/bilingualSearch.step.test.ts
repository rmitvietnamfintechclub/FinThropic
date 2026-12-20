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
    expect(t.answer.mock.calls[0][0].prompt).toContain("Question: " + query);
    expect(t.generate).toHaveBeenCalledTimes(1);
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
  it("starts the original embedding and the follow-up rewrite together, omitting prior answers", async () => {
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
    expect(t.generate.mock.calls[0][0].prompt).not.toContain("secret answer");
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
});
