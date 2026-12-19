import { describe, expect, it, vi } from "vitest";
import { ProviderError } from "@/server/ai/errors";
import type { Session } from "@/server/modules/auth";
import { ConversationNotFoundError } from "../errors";
import type { ConversationRepository } from "../interfaces/chat.interface";
import type { RagContext } from "../rag/types";
import { conversationTitle, DefaultChatService, type PipelineRunner } from "./chat.service";

const CHUNK_ID = "0b7c1a52-9a3e-4f43-8d0e-6f1d2c3b4a51";
const CONVERSATION_ID = "5f0c2d7e-8b1a-4c3d-9e2f-0a1b2c3d4e5f";
const REQUEST_ID = "req-1";
const MEMBER_SESSION: Session = { userId: "u-member", role: "member", accessToken: "member-jwt" };

function context(fields: Partial<RagContext>): RagContext {
  return { question: "q", history: [], chunks: [], citations: [], timings: {}, ...fields };
}

function fakeConversations() {
  return {
    assertOwn: vi.fn<ConversationRepository["assertOwn"]>().mockResolvedValue(undefined),
    recentHistory: vi
      .fn<NonNullable<ConversationRepository["recentHistory"]>>()
      .mockResolvedValue([]),
    saveTurn: vi.fn<ConversationRepository["saveTurn"]>().mockResolvedValue(CONVERSATION_ID),
  };
}

function serviceReturning(ctx: RagContext) {
  const run = vi.fn<PipelineRunner>().mockResolvedValue(ctx);
  const conversations = fakeConversations();
  return { run, conversations, service: new DefaultChatService(run, conversations) };
}

describe("DefaultChatService", () => {
  it("runs the pipeline with the question, empty history, and caller session", async () => {
    const { run, service } = serviceReturning(
      context({ answer: "No answer.", outcome: "not_available" }),
    );
    await service.ask({
      question: "What is the fee?",
      session: MEMBER_SESSION,
      requestId: REQUEST_ID,
    });
    expect(run).toHaveBeenCalledWith({
      question: "What is the fee?",
      history: [],
      session: MEMBER_SESSION,
    });
  });

  it("returns the answer, its citations and the outcome", async () => {
    const citations = [{ number: 1, chunkId: CHUNK_ID, documentName: "Club handbook", page: 3 }];
    const { service } = serviceReturning(
      context({ answer: "Paid each semester [1].", citations, outcome: "answered" }),
    );
    expect(
      await service.ask({
        question: "What is the fee?",
        session: MEMBER_SESSION,
        requestId: REQUEST_ID,
      }),
    ).toEqual({
      text: "Paid each semester [1].",
      citations,
      outcome: "answered",
      conversationId: CONVERSATION_ID,
    });
  });

  it("returns the fallback reply with no citations when nothing relevant was found", async () => {
    const { service } = serviceReturning(
      context({
        answer: "I could not find this in the club documents.",
        outcome: "not_available",
        citations: [{ number: 1, chunkId: CHUNK_ID, documentName: "Club handbook", page: 3 }],
      }),
    );
    const result = await service.ask({
      question: "Who won in 1998?",
      session: MEMBER_SESSION,
      requestId: REQUEST_ID,
    });
    expect(result.outcome).toBe("not_available");
    expect(result.citations).toEqual([]);
  });

  it("fails loudly if the pipeline ends without an answer, and saves nothing", async () => {
    const { service, conversations } = serviceReturning(context({}));
    await expect(
      service.ask({ question: "Hi", session: MEMBER_SESSION, requestId: REQUEST_ID }),
    ).rejects.toThrow("without an answer");
    expect(conversations.saveTurn).not.toHaveBeenCalled();
  });
});

// #400: each question and its answer are saved in the caller's conversation.
describe("DefaultChatService saving the turn", () => {
  const citations = [{ number: 1, chunkId: CHUNK_ID, documentName: "Club handbook", page: 3 }];
  const answered = context({ answer: "Paid each semester [1].", citations, outcome: "answered" });

  it("starts a conversation for the session's user, titled from the question", async () => {
    const { service, conversations } = serviceReturning(answered);
    await service.ask({
      question: "What is the fee?",
      session: MEMBER_SESSION,
      requestId: REQUEST_ID,
    });

    expect(conversations.assertOwn).not.toHaveBeenCalled();
    expect(conversations.saveTurn).toHaveBeenCalledWith({
      userId: "u-member",
      conversationId: undefined,
      title: "What is the fee?",
      question: "What is the fee?",
      answer: "Paid each semester [1].",
      citations,
      outcome: "answered",
      requestId: REQUEST_ID,
    });
  });

  it("checks the conversation is the caller's, with their token, before the pipeline runs", async () => {
    const { run, service, conversations } = serviceReturning(answered);
    const order: string[] = [];
    conversations.assertOwn.mockImplementation(async () => void order.push("assertOwn"));
    run.mockImplementation(async () => (order.push("pipeline"), answered));

    const result = await service.ask({
      question: "When is it due?",
      conversationId: CONVERSATION_ID,
      session: MEMBER_SESSION,
      requestId: REQUEST_ID,
    });

    expect(order).toEqual(["assertOwn", "pipeline"]);
    expect(conversations.assertOwn).toHaveBeenCalledWith(CONVERSATION_ID, "member-jwt");
    expect(conversations.saveTurn).toHaveBeenCalledWith(
      expect.objectContaining({ conversationId: CONVERSATION_ID, question: "When is it due?" }),
    );
    expect(result.conversationId).toBe(CONVERSATION_ID);
  });

  it("does not run the pipeline or save for someone else's conversation (TC3 of #399)", async () => {
    const { run, service, conversations } = serviceReturning(answered);
    conversations.assertOwn.mockRejectedValue(new ConversationNotFoundError());

    await expect(
      service.ask({
        question: "Hi",
        conversationId: CONVERSATION_ID,
        session: MEMBER_SESSION,
        requestId: REQUEST_ID,
      }),
    ).rejects.toBeInstanceOf(ConversationNotFoundError);
    expect(run).not.toHaveBeenCalled();
    expect(conversations.saveTurn).not.toHaveBeenCalled();
  });

  it("saves nothing when the AI provider fails, so a retry leaves no half turn", async () => {
    const { run, service, conversations } = serviceReturning(answered);
    run.mockRejectedValue(new ProviderError("timeout", "the model timed out"));

    await expect(
      service.ask({ question: "Hi", session: MEMBER_SESSION, requestId: REQUEST_ID }),
    ).rejects.toBeInstanceOf(ProviderError);
    expect(conversations.saveTurn).not.toHaveBeenCalled();
  });

  it("saves the fallback reply with no citations: it is what the member saw", async () => {
    const { service, conversations } = serviceReturning(
      context({ answer: "Not in the documents.", citations, outcome: "not_available" }),
    );
    await service.ask({
      question: "Who won in 1998?",
      session: MEMBER_SESSION,
      requestId: REQUEST_ID,
    });
    expect(conversations.saveTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        answer: "Not in the documents.",
        citations: [],
        outcome: "not_available",
      }),
    );
  });

  it("passes on a conversation deleted while the answer was written", async () => {
    const { service, conversations } = serviceReturning(answered);
    conversations.saveTurn.mockRejectedValue(new ConversationNotFoundError());
    await expect(
      service.ask({
        question: "Hi",
        conversationId: CONVERSATION_ID,
        session: MEMBER_SESSION,
        requestId: REQUEST_ID,
      }),
    ).rejects.toBeInstanceOf(ConversationNotFoundError);
  });
});

describe("conversationTitle", () => {
  it("is the question, trimmed", () => {
    expect(conversationTitle("  What is the fee?  ")).toBe("What is the fee?");
  });

  it("stops at 100 characters, the rename limit, without a trailing space", () => {
    expect(conversationTitle("a".repeat(150))).toBe("a".repeat(100));
    expect(conversationTitle(`${"a".repeat(99)} bcd`)).toBe("a".repeat(99));
  });

  it("never cuts an emoji in half", () => {
    const title = conversationTitle(`${"a".repeat(99)}😀 and more`);
    expect(title).toBe("a".repeat(99));
    expect(title.length).toBeLessThanOrEqual(100);
  });
});

it("loads the last REWRITE_HISTORY_TURNS turns with answers on follow-up questions after assertOwn (#147)", async () => {
  const firstTwoTurns = [
    { role: "user" as const, text: "CFA Learning Hub là gì?" },
    { role: "assistant" as const, text: "Chương trình đào tạo tài chính của CLB [1]." },
    { role: "user" as const, text: "Có bao nhiêu buổi?" },
    { role: "assistant" as const, text: "Gồm 6 buổi vào cuối tuần [1]." },
  ];
  const { run, conversations, service } = serviceReturning(
    context({ outcome: "answered", answer: "Chi tiết từng buổi [1]." }),
  );
  conversations.recentHistory.mockResolvedValue(firstTwoTurns);
  const input = {
    question: "là sao",
    session: MEMBER_SESSION,
    conversationId: CONVERSATION_ID,
    requestId: REQUEST_ID,
  };
  await service.ask(input);
  expect(conversations.assertOwn).toHaveBeenCalledWith(CONVERSATION_ID, MEMBER_SESSION.accessToken);
  expect(conversations.recentHistory).toHaveBeenCalledWith(
    CONVERSATION_ID,
    MEMBER_SESSION.accessToken,
    3,
  );
  expect(run).toHaveBeenCalledWith(expect.objectContaining({ history: firstTwoTurns }));

  await service.askStream(input, { onDelta: () => {} });
  expect(run).toHaveBeenCalledTimes(2);
  expect(run).toHaveBeenLastCalledWith(expect.objectContaining({ history: firstTwoTurns }));

  conversations.recentHistory.mockRejectedValueOnce(new Error("messages history read failed"));
  await expect(service.ask(input)).rejects.toThrow("messages history read failed");
  expect(run).toHaveBeenCalledTimes(2);
  expect(conversations.saveTurn).toHaveBeenCalledTimes(2);

  conversations.assertOwn.mockRejectedValue(new ConversationNotFoundError());
  await expect(service.ask(input)).rejects.toBeInstanceOf(ConversationNotFoundError);
  expect(conversations.recentHistory).toHaveBeenCalledTimes(3);
  expect(run).toHaveBeenCalledTimes(2);
});
