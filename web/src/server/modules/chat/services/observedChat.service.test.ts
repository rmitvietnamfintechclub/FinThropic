import { afterEach, describe, expect, it, vi } from "vitest";
import { startAiCall } from "@/server/ai/callObserver";
import { ProviderError } from "@/server/ai/errors";
import type { Session } from "@/server/modules/auth";
import { ConversationNotFoundError } from "../errors";
import type { ConversationRepository } from "../interfaces/chat.interface";
import type { AnswerTelemetry, AnswerTelemetryCall } from "../interfaces/telemetry.interface";
import { runPipeline } from "../rag/pipeline";
import type { RagChunk, RagContext, RagStep } from "../rag/types";
import { observeSteps } from "../telemetry/trace";
import { DefaultChatService } from "./chat.service";
import { ObservedChatService } from "./observedChat.service";

const CONVERSATION_ID = "5f0c2d7e-8b1a-4c3d-9e2f-0a1b2c3d4e5f";
const LUNA = "openai-compatible:gpt-6-luna";

// Every place private text can enter: none of these may reach a row or a log line.
const SECRETS = {
  question: "SECRET-QUESTION s1234567 0901234567",
  history: "SECRET-HISTORY",
  answer: "SECRET-ANSWER person@example.test",
  passage: "SECRET-PASSAGE",
  document: "SECRET-DOCUMENT.pdf",
  person: "SECRET-USER",
  token: "SECRET-TOKEN",
  error: "SECRET-ERROR",
};
const SESSION: Session = { userId: SECRETS.person, role: "member", accessToken: SECRETS.token };

const chunk = (n: number, score: number): RagChunk => ({
  chunkId: `00000000-0000-4000-8000-00000000000${n}`,
  documentId: `00000000-0000-4000-9000-00000000000${n}`,
  documentName: SECRETS.document,
  text: SECRETS.passage,
  page: 1,
  score,
});
const POOL = [chunk(1, 0.7), chunk(2, 0), chunk(3, 0.6)];

function step(name: string, run: (ctx: RagContext) => RagContext | Promise<RagContext>): RagStep {
  return { name, run: async (ctx) => run(ctx) };
}

/** A pipeline with the real step names and fake work. */
function pipeline(overrides: Partial<Record<string, RagStep["run"]>> = {}): RagStep[] {
  const steps = [
    step("bilingualSearch", (ctx) => ({
      ...ctx,
      vectorMatches: [POOL[0], POOL[2], POOL[0]],
      chunks: POOL,
    })),
    step("rerank", (ctx) => {
      const call = startAiCall("rerank", LUNA);
      call.usage({ inputTokens: 1_000_000, outputTokens: 1_000_000 });
      call.rankScores([0.8, 0.5, 0]);
      call.end("ok");
      return { ...ctx, chunks: [POOL[2], POOL[1]] };
    }),
    step("threshold", (ctx) => ctx),
    step("generate", (ctx) => {
      const call = startAiCall("answer", "google:unpriced-model");
      call.usage({ inputTokens: 10, outputTokens: 5 });
      call.end("ok");
      return {
        ...ctx,
        answer: SECRETS.answer,
        outcome: "answered",
        citations: [
          { number: 1, chunkId: POOL[2].chunkId, documentName: SECRETS.document, page: 1 },
        ],
      };
    }),
  ];
  return steps.map((s) => ({ name: s.name, run: overrides[s.name] ?? s.run }));
}

function setup({
  enabled = true,
  steps = pipeline(),
  save = async () => {},
  saveTurn = async () => CONVERSATION_ID,
}: {
  enabled?: boolean;
  steps?: RagStep[];
  save?: (row: AnswerTelemetry, calls: AnswerTelemetryCall[]) => Promise<void>;
  saveTurn?: ConversationRepository["saveTurn"];
} = {}) {
  const tasks: (() => Promise<void>)[] = [];
  const repository = { save: vi.fn(save) };
  const conversations: ConversationRepository = {
    assertOwn: vi.fn().mockResolvedValue(undefined),
    recentHistory: vi.fn().mockResolvedValue([{ role: "user", text: SECRETS.history }]),
    saveTurn: vi.fn(saveTurn),
  };
  const observed = observeSteps(steps);
  const inner = new DefaultChatService((input) => runPipeline(input, observed), conversations);
  const afterReply = vi.fn((task: () => Promise<void>) => void tasks.push(task));
  const service = new ObservedChatService(inner, {
    isEnabled: () => enabled,
    repository,
    afterReply,
    pipelineVersion: () => "bilingual@a172fba",
    promptVersion: "answer-v4",
  });
  const flush = () => Promise.all(tasks.map((task) => task()));
  const input = { question: SECRETS.question, session: SESSION, requestId: "req-1" };
  return { service, inner, conversations, repository, afterReply, flush, input };
}

function captureLogs(): string[] {
  const lines: string[] = [];
  for (const method of ["log", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((line: unknown) => void lines.push(String(line)));
  }
  return lines;
}

function expectNoSecrets(value: unknown) {
  const text = JSON.stringify(value);
  for (const secret of Object.values(SECRETS)) expect(text).not.toContain(secret);
  expect(text).not.toContain("SECRET");
}

afterEach(() => vi.restoreAllMocks());

describe("ObservedChatService", () => {
  it("saves ids, counts, scores, tokens and cost of an answered question", async () => {
    const { service, repository, flush, input } = setup();
    await service.ask({ ...input, conversationId: CONVERSATION_ID });
    await flush();

    const [row, calls] = repository.save.mock.calls[0];
    expect(row).toMatchObject({
      request_id: "req-1",
      pipeline_version: "bilingual@a172fba",
      prompt_version: "answer-v4",
      outcome: "answered",
      failed_step: null,
      error_kind: null,
      retrieved_count: 2,
      candidate_count: 3,
      used_count: 2,
      citation_count: 1,
      top_score: 0.7,
      candidate_scores: [0.7, 0, 0.6],
      used_chunk_ids: [POOL[2].chunkId, POOL[1].chunkId],
      used_document_ids: [POOL[2].documentId, POOL[1].documentId],
      used_scores: [0.6, 0],
      used_rerank_scores: [0.8, 0.5],
    });
    expect(calls).toMatchObject([
      { operation: "rerank", model: LUNA, status: "ok", input_tokens: 1_000_000, cost_usd: 0.625 },
      // A model without a known price has no cost, never a guess.
      { operation: "answer", status: "ok", input_tokens: 10, output_tokens: 5, cost_usd: null },
    ]);
  });

  it("never saves or logs a question, an answer, a passage, a name or a person", async () => {
    const lines = captureLogs();
    const fail = () => {
      throw new Error(SECRETS.error);
    };
    const runs = [
      setup(),
      setup({ steps: pipeline({ generate: fail }) }),
      setup({ saveTurn: fail }),
      setup({ save: fail }),
    ];
    for (const { service, flush, input } of runs) {
      await service.ask({ ...input, conversationId: CONVERSATION_ID }).catch(() => undefined);
      await flush();
    }
    for (const { repository } of runs) {
      expect(repository.save).toHaveBeenCalledOnce();
      expectNoSecrets(repository.save.mock.calls[0]);
    }
    expect(lines.some((line) => line.includes("chat.telemetry_not_saved"))).toBe(true);
    expectNoSecrets(lines);
  });

  it("does nothing while it is off, and the answer is the same as with it on", async () => {
    const off = setup({ enabled: false });
    const on = setup();
    const answer = await off.service.ask(off.input);
    await off.flush();
    expect(off.afterReply).not.toHaveBeenCalled();
    expect(off.repository.save).not.toHaveBeenCalled();
    expect(answer).toEqual(await on.service.ask(on.input));
    expect(on.conversations.saveTurn).toHaveBeenCalledWith(
      vi.mocked(off.conversations.saveTurn).mock.calls[0][0],
    );
  });

  it("returns the answer before the numbers are saved", async () => {
    const { service, repository, input } = setup();
    await expect(service.ask(input)).resolves.toMatchObject({ outcome: "answered" });
    expect(repository.save).not.toHaveBeenCalled();
  });

  it("still answers when saving fails, or cannot be scheduled", async () => {
    const lines = captureLogs();
    const broken = setup({ save: async () => Promise.reject(new TypeError(SECRETS.error)) });
    await expect(broken.service.ask(broken.input)).resolves.toMatchObject({ outcome: "answered" });
    await expect(broken.flush()).resolves.toBeDefined();

    const unscheduled = setup();
    unscheduled.afterReply.mockImplementation(() => {
      throw new Error(SECRETS.error);
    });
    await expect(unscheduled.service.ask(unscheduled.input)).resolves.toMatchObject({
      outcome: "answered",
    });
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0])).toMatchObject({ requestId: "req-1", errorName: "TypeError" });
  });

  it.each([
    [new ProviderError("timeout", "x"), "timeout"],
    [new ProviderError("failure", "x"), "provider"],
    [new Error("x"), "internal"],
  ])("names the step that failed and rethrows the same error (%#)", async (error, kind) => {
    const { service, repository, flush, input } = setup({
      steps: pipeline({ generate: async () => Promise.reject(error) }),
    });
    await expect(service.ask(input)).rejects.toBe(error);
    await flush();
    expect(repository.save.mock.calls[0][0]).toMatchObject({
      outcome: "failed",
      failed_step: "generate",
      error_kind: kind,
      used_count: 2,
      citation_count: 0,
    });
  });

  it("tells a failed save of the answer from a failed step", async () => {
    const { service, repository, flush, input } = setup({
      saveTurn: async () => Promise.reject(new Error("x")),
    });
    await expect(service.ask(input)).rejects.toThrow("x");
    await flush();
    expect(repository.save.mock.calls[0][0]).toMatchObject({
      outcome: "failed",
      failed_step: "save",
    });
  });

  it("marks a question the member stopped as cancelled, not failed", async () => {
    const controller = new AbortController();
    const { service, repository, flush, input } = setup({
      steps: pipeline({
        generate: async (ctx) => {
          controller.abort();
          ctx.signal?.throwIfAborted();
          return ctx;
        },
      }),
    });
    await expect(
      service.askStream(input, { onDelta: () => {}, signal: controller.signal }),
    ).rejects.toThrow();
    await flush();
    expect(repository.save.mock.calls[0][0]).toMatchObject({
      outcome: "cancelled",
      error_kind: null,
    });
  });

  it("shows a rerank the step stopped waiting for, with no rerank scores", async () => {
    const { service, repository, flush, input } = setup({
      steps: pipeline({
        rerank: async (ctx) => {
          startAiCall("rerank", LUNA);
          return { ...ctx, chunks: ctx.chunks.slice(0, 2) };
        },
      }),
    });
    await service.ask(input);
    await flush();
    const [row, calls] = repository.save.mock.calls[0];
    expect(row.used_rerank_scores).toBeNull();
    expect(calls[0]).toMatchObject({ status: "unfinished", input_tokens: null, cost_usd: null });
  });

  it("never mixes the candidates of a first search with the passages of a second one", async () => {
    const second = chunk(4, 0.9);
    const steps = pipeline({
      threshold: async (ctx) => ({ ...ctx, vectorMatches: [second], chunks: [second] }),
    });
    const { service, repository, flush, input } = setup({ steps });
    await service.ask(input);
    await flush();
    expect(repository.save.mock.calls[0][0]).toMatchObject({
      top_score: 0.9,
      candidate_count: 0,
      candidate_chunk_ids: [],
      used_chunk_ids: [second.chunkId],
    });
  });

  it("records nothing for a conversation that is not the caller's", async () => {
    const { service, conversations, afterReply, input } = setup();
    vi.mocked(conversations.assertOwn).mockRejectedValue(new ConversationNotFoundError());
    await expect(service.ask({ ...input, conversationId: CONVERSATION_ID })).rejects.toBeInstanceOf(
      ConversationNotFoundError,
    );
    expect(afterReply).not.toHaveBeenCalled();
  });

  it("keeps two questions asked at the same time apart", async () => {
    const { service, repository, flush, input } = setup();
    await Promise.all([service.ask(input), service.ask({ ...input, requestId: "req-2" })]);
    await flush();
    const saved = repository.save.mock.calls;
    expect(saved.map(([row]) => row.request_id).toSorted()).toEqual(["req-1", "req-2"]);
    for (const [, calls] of saved) expect(calls).toHaveLength(2);
  });
});
