import { afterEach, describe, expect, it, vi } from "vitest";
import { ProviderError } from "@/server/ai/errors";
import type { Reranker } from "@/server/ai/ports";
import {
  MERGED_CONTEXT_LIMIT,
  RELEVANCE_THRESHOLD,
  RERANKED_CONTEXT_LIMIT,
} from "../../constants/chat.constants";
import type { RagChunk, RagContext } from "../types";
import { createRerankStep as createStep, type RerankStepOptions } from "./rerank.step";

const ORIGINAL_LOG_LEVEL = process.env.LOG_LEVEL;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  if (ORIGINAL_LOG_LEVEL === undefined) {
    delete process.env.LOG_LEVEL;
  } else {
    process.env.LOG_LEVEL = ORIGINAL_LOG_LEVEL;
  }
});

function makeChunk(id: string, score: number, text = `Passage ${id}`): RagChunk {
  return {
    chunkId: id,
    documentName: `${id}.pdf`,
    text,
    page: 1,
    score,
  };
}

function makeCtx(chunks: RagChunk[], overrides: Partial<RagContext> = {}): RagContext {
  return {
    question: "What is the club email address?",
    history: [],
    chunks,
    citations: [],
    timings: {},
    ...overrides,
  };
}

/** The mechanics are tested with a cut of 6, so the candidate lists stay short. */
const createRerankStep = (
  reranker: Parameters<typeof createStep>[0],
  options?: RerankStepOptions,
) => createStep(reranker, { limit: MERGED_CONTEXT_LIMIT, ...options });

describe("rerank step (#466)", () => {
  it("keeps 12 passages by default: the reranker's picks first, then the search order (ADR 0047)", async () => {
    const candidates = Array.from({ length: 20 }, (_, i) => makeChunk(`c${i}`, 0.8 - i * 0.01));
    const picks: Reranker = { rerank: async () => [{ index: 15, score: 1 }] };
    const out = await createStep(picks).run(makeCtx(candidates, { vectorMatches: candidates }));
    expect(out.chunks).toHaveLength(RERANKED_CONTEXT_LIMIT);
    expect(out.chunks.map((c) => c.chunkId)).toEqual([
      "c15",
      ...candidates.slice(0, RERANKED_CONTEXT_LIMIT - 1).map((c) => c.chunkId),
    ]);
  });

  it("reads an empty ranking as 'no passage fits', not as a failure", async () => {
    process.env.LOG_LEVEL = "info";
    const info = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const candidates = Array.from({ length: 20 }, (_, i) => makeChunk(`c${i}`, 0.8 - i * 0.01));
    const none: Reranker = { rerank: async () => [] };
    const out = await createStep(none).run(makeCtx(candidates, { vectorMatches: candidates }));
    expect(out.chunks).toEqual(candidates.slice(0, RERANKED_CONTEXT_LIMIT));
    expect(warn).not.toHaveBeenCalled();
    expect(JSON.parse(String(info.mock.calls[0][0]))).toMatchObject({ ran: true, outcome: "none" });
  });

  it("reorders >6 candidates best-first, promotes an email chunk over templates, and preserves cosine score", async () => {
    const candidates = [
      ...Array.from({ length: 8 }, (_, idx) =>
        makeChunk(`tpl-${idx + 1}`, 0.85 - idx * 0.01, "Template email field: ___"),
      ),
      makeChunk("email-9", 0.72, "Official email: fintechclub.sgs@rmit.edu.vn"),
      makeChunk("misc-10", 0.65, "General meeting notes"),
    ];
    const seen: { query: string; passages: string[] }[] = [];
    const reranker: Reranker = {
      async rerank(query, passages) {
        seen.push({ query, passages });
        return [
          { index: 8, score: 0.99 },
          { index: 0, score: 0.45 },
          { index: 1, score: 0.4 },
          { index: 2, score: 0.35 },
          { index: 3, score: 0.3 },
          { index: 4, score: 0.25 },
        ];
      },
    };

    const result = await createRerankStep(reranker).run(
      makeCtx(candidates, {
        rewritten: "What is the official RMIT FinTech Club email address?",
        vectorMatches: candidates,
      }),
    );

    expect(seen).toHaveLength(1);
    expect(seen[0].query).toBe("What is the official RMIT FinTech Club email address?");
    expect(seen[0].passages).toHaveLength(10);
    expect(seen[0].passages[8]).toContain("fintechclub.sgs@rmit.edu.vn");

    expect(result.chunks).toHaveLength(MERGED_CONTEXT_LIMIT);
    expect(result.chunks[0]).toMatchObject({ chunkId: "email-9", score: 0.72 });
    expect(result.chunks[1]).toMatchObject({ chunkId: "tpl-1", score: 0.85 });
    expect(result.vectorMatches).toBe(candidates);
  });

  it("includes top vectorMatches beyond RERANK_RRF_QUOTA in the rerank pool while falling back to strict RRF top 6", async () => {
    const rrfTail = Array.from({ length: 16 }, (_, idx) =>
      makeChunk(`rrf-${idx + 1}`, 0.75 - idx * 0.005, `Keyword-heavy template ${idx + 1}`),
    );
    const vectorBeyond20 = [
      ...rrfTail.slice(0, 5),
      makeChunk("vec-23-email", 0.64, "Official email: fintechclub.sgs@rmit.edu.vn"),
    ];

    const seenPassages: string[] = [];
    const promotingReranker: Reranker = {
      async rerank(_query, passages) {
        seenPassages.push(...passages);
        const emailIdx = passages.findIndex((p) => p.includes("fintechclub.sgs@rmit.edu.vn"));
        return [{ index: emailIdx, score: 0.99 }];
      },
    };

    const promoted = await createRerankStep(promotingReranker).run(
      makeCtx(rrfTail, { vectorMatches: vectorBeyond20 }),
    );
    expect(seenPassages.some((p) => p.includes("fintechclub.sgs@rmit.edu.vn"))).toBe(true);
    expect(promoted.chunks).toHaveLength(MERGED_CONTEXT_LIMIT);
    expect(promoted.chunks[0]).toMatchObject({ chunkId: "vec-23-email", score: 0.64 });

    const brokenReranker: Reranker = {
      async rerank() {
        throw new Error("boom");
      },
    };
    const fallback = await createRerankStep(brokenReranker).run(
      makeCtx(rrfTail, { vectorMatches: vectorBeyond20 }),
    );
    expect(fallback.chunks.map((c) => c.chunkId)).toEqual(
      rrfTail.slice(0, MERGED_CONTEXT_LIMIT).map((c) => c.chunkId),
    );
  });

  it("skips the reranker when <= limit, when reranker is null, or when below relevance threshold", async () => {
    const spyReranker: Reranker = { rerank: vi.fn() };
    const step = createRerankStep(spyReranker);

    const small = Array.from({ length: 6 }, (_, i) => makeChunk(`c${i}`, 0.8));
    expect((await step.run(makeCtx(small))).chunks.map((c) => c.chunkId)).toEqual(
      small.map((c) => c.chunkId),
    );

    const lowScore = Array.from({ length: 8 }, (_, i) =>
      makeChunk(`low${i}`, RELEVANCE_THRESHOLD - 0.1),
    );
    const lowOut = await step.run(makeCtx(lowScore));
    expect(lowOut.chunks).toHaveLength(MERGED_CONTEXT_LIMIT);
    expect(lowOut.chunks.map((c) => c.chunkId)).toEqual(
      lowScore.slice(0, MERGED_CONTEXT_LIMIT).map((c) => c.chunkId),
    );

    const noopOut = await createRerankStep(null).run(
      makeCtx(Array.from({ length: 8 }, (_, i) => makeChunk(`n${i}`, 0.8))),
    );
    expect(noopOut.chunks).toHaveLength(MERGED_CONTEXT_LIMIT);
    expect(spyReranker.rerank).not.toHaveBeenCalled();
  });

  it("falls back to RRF order on timeout and provider error without logging prose", async () => {
    process.env.LOG_LEVEL = "info";
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const candidates = Array.from({ length: 8 }, (_, i) =>
      makeChunk(`doc-${i}`, 0.85 - i * 0.01, `Secret chunk prose ${i}`),
    );

    vi.useFakeTimers();
    const stalledReranker: Reranker = { rerank: () => new Promise(() => {}) };
    const timedPromise = createRerankStep(stalledReranker, { timeoutMs: 25 }).run(
      makeCtx(candidates, { question: "Secret user question?" }),
    );
    await vi.advanceTimersByTimeAsync(25);
    const timedResult = await timedPromise;
    expect(timedResult.chunks.map((c) => c.chunkId)).toEqual(
      candidates.slice(0, MERGED_CONTEXT_LIMIT).map((c) => c.chunkId),
    );
    vi.useRealTimers();

    const failingReranker: Reranker = {
      rerank: async () => {
        throw new Error("provider failure with Secret user question?");
      },
    };
    const errorResult = await createRerankStep(failingReranker).run(
      makeCtx(candidates, { question: "Secret user question?" }),
    );
    expect(errorResult.chunks.map((c) => c.chunkId)).toEqual(
      candidates.slice(0, MERGED_CONTEXT_LIMIT).map((c) => c.chunkId),
    );

    const logs = warnSpy.mock.calls.map((c) => String(c[0]));
    expect(logs).toHaveLength(2);
    expect(JSON.parse(logs[0])).toMatchObject({
      message: "chat.rerank_fallback",
      ran: true,
      outcome: "timeout",
      reason: "timeout",
    });
    expect(JSON.parse(logs[1])).toMatchObject({
      message: "chat.rerank_fallback",
      ran: true,
      outcome: "fallback",
      reason: "error",
      errorName: "Error",
    });
    for (const log of logs) {
      expect(log).not.toContain("Secret chunk prose");
      expect(log).not.toContain("Secret user question");
    }
  });

  it("falls back to RRF order when the reranker returns invalid or duplicate indexes", async () => {
    const candidates = Array.from({ length: 8 }, (_, i) => makeChunk(`k-${i}`, 0.8));
    for (const badReturn of [
      [],
      [{ index: 99, score: 0.9 }],
      [
        { index: 0, score: 0.9 },
        { index: 0, score: 0.8 },
      ],
      [{ index: 0, score: Number.NaN }],
    ]) {
      const badReranker: Reranker = {
        rerank: async () => badReturn,
      };
      const out = await createRerankStep(badReranker).run(makeCtx(candidates));
      expect(out.chunks.map((c) => c.chunkId)).toEqual(
        candidates.slice(0, MERGED_CONTEXT_LIMIT).map((c) => c.chunkId),
      );
    }
  });

  it("shows the reranker the search wording next to a short question, once", async () => {
    const candidates = Array.from({ length: 8 }, (_, idx) => makeChunk(`w-${idx}`, 0.8));
    const queries: string[] = [];
    const step = createRerankStep({
      async rerank(query) {
        queries.push(query);
        return [{ index: 0, score: 1 }];
      },
    });
    const wording = "What is the club's phone number?";
    await step.run(makeCtx(candidates, { question: "phone ?", searchQuestion: wording }));
    await step.run(makeCtx(candidates, { question: wording, searchQuestion: wording }));
    expect(queries).toEqual([`phone ?\nSearched as: ${wording}`, wording]);
  });

  it("logs ProviderError timeout as timeout, passes previousQuestion when rewritten is unset, formats sheet without null row, and respects signal abort", async () => {
    process.env.LOG_LEVEL = "info";
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const candidates: RagChunk[] = Array.from({ length: 8 }, (_, idx) => ({
      chunkId: `s-${idx}`,
      documentName: "Budget.xlsx",
      text: `Row ${idx}`,
      page: null,
      sheet: "Events",
      row: idx === 0 ? null : idx,
      score: 0.85 - idx * 0.01,
    }));

    let capturedQuery = "";
    let capturedPassages: string[] = [];
    const timeoutReranker: Reranker = {
      async rerank(query, passages) {
        capturedQuery = query;
        capturedPassages = passages;
        throw new ProviderError("timeout", "AI rerank timeout");
      },
    };

    await createRerankStep(timeoutReranker).run(
      makeCtx(candidates, {
        question: "What about workshops?",
        previousQuestion: "When does the club meet?",
      }),
    );

    expect(capturedQuery).toContain("When does the club meet?");
    expect(capturedQuery).toContain("What about workshops?");
    expect(capturedPassages[0]).toBe("[Budget.xlsx, Events]\nRow 0");
    expect(capturedPassages[0]).not.toContain("null");
    expect(capturedPassages[1]).toBe("[Budget.xlsx, Events row 1]\nRow 1");

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(warnSpy.mock.calls[0][0]))).toMatchObject({
      message: "chat.rerank_fallback",
      ran: true,
      outcome: "timeout",
      reason: "timeout",
    });

    const controller = new AbortController();
    const stalled: Reranker = {
      rerank: () => new Promise(() => {}),
    };
    const abortedRun = createRerankStep(stalled).run(
      makeCtx(candidates, { signal: controller.signal }),
    );
    controller.abort();
    await expect(abortedRun).rejects.toThrow();
  });

  it("preserves bilingual rescue alongside original leader when fallback occurs beyond rank 6", async () => {
    const orig0 = makeChunk("orig-0", 0.45, "Original weak top match");
    const rescue = makeChunk("alt-rescue", 0.86, "Relevant rewritten match");
    const middle = Array.from({ length: 5 }, (_, i) => makeChunk(`mid-${i}`, 0.4));
    const merged = [...middle, orig0, rescue];

    const broken: Reranker = {
      async rerank() {
        throw new Error("boom");
      },
    };
    const out = await createRerankStep(broken).run(
      makeCtx(merged, { vectorMatches: [orig0, ...middle, rescue] }),
    );
    expect(out.chunks).toHaveLength(MERGED_CONTEXT_LIMIT);
    expect(out.chunks[4]).toMatchObject({ chunkId: "alt-rescue", score: 0.86 });
    expect(out.chunks[5]).toMatchObject({ chunkId: "orig-0", score: 0.45 });
  });
});
