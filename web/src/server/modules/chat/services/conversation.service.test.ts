import { describe, expect, it, vi } from "vitest";
import type { Session } from "@/server/modules/auth";
import { UNTITLED_CONVERSATION } from "../constants/chat.constants";
import type {
  ConversationHistoryRepository,
  StoredConversation,
  StoredMessage,
} from "../interfaces/chat.interface";
import { DefaultConversationService, toTurns } from "./conversation.service";

const CONVERSATION_ID = "5f0c2d7e-8b1a-4c3d-9e2f-0a1b2c3d4e5f";
const CHUNK_ID = "0b7c1a52-9a3e-4f43-8d0e-6f1d2c3b4a51";
const SESSION: Session = { userId: "u-member", role: "member", accessToken: "member-jwt" };
const STORED: StoredConversation = {
  id: CONVERSATION_ID,
  title: "What is the fee?",
  updatedAt: "2026-12-14T08:00:00.000Z",
};
const citations = [{ number: 1, chunkId: CHUNK_ID, documentName: "Club handbook", page: 3 }];

const question = (id: string, content: string): StoredMessage => ({
  id,
  role: "user",
  content,
  citations: [],
  rating: null,
  outcome: null,
  requestId: null,
});
const answer = (
  id: string,
  content: string,
  extra: Partial<StoredMessage> = {},
): StoredMessage => ({
  id,
  role: "assistant",
  content,
  citations: [],
  rating: null,
  outcome: "answered",
  requestId: `req-${id}`,
  ...extra,
});

function fakeRepository(): {
  [K in keyof ConversationHistoryRepository]: ReturnType<
    typeof vi.fn<ConversationHistoryRepository[K]>
  >;
} {
  return {
    listOwn: vi.fn<ConversationHistoryRepository["listOwn"]>(),
    findOwn: vi.fn<ConversationHistoryRepository["findOwn"]>(),
    renameOwn: vi.fn<ConversationHistoryRepository["renameOwn"]>(),
    deleteOwn: vi.fn<ConversationHistoryRepository["deleteOwn"]>(),
    rateOwn: vi.fn<ConversationHistoryRepository["rateOwn"]>(),
  };
}

describe("toTurns", () => {
  it("pairs each question with the answer saved after it, oldest first", () => {
    const turns = toTurns([
      question("m1", "What is the fee?"),
      answer("m2", "Paid each semester [1].", { citations, rating: 1 }),
      question("m3", "Who won in 1998?"),
      answer("m4", "Not in the documents.", { outcome: "not_available", rating: -1 }),
    ]);

    expect(turns).toEqual([
      {
        question: "What is the fee?",
        answer: {
          text: "Paid each semester [1].",
          citations,
          outcome: "answered",
          requestId: "req-m2",
        },
        rating: "up",
      },
      {
        question: "Who won in 1998?",
        answer: {
          text: "Not in the documents.",
          citations: [],
          outcome: "not_available",
          requestId: "req-m4",
        },
        rating: "down",
      },
    ]);
  });

  it("gives an unrated answer a null rating", () => {
    const [turn] = toTurns([question("m1", "Q"), answer("m2", "A")]);
    expect(turn.rating).toBeNull();
  });

  it("skips a message without its pair instead of showing half a turn", () => {
    const turns = toTurns([
      answer("m0", "An answer with no question"),
      question("m1", "Q"),
      answer("m2", "A"),
      question("m3", "A question with no answer"),
    ]);
    expect(turns.map((turn) => turn.question)).toEqual(["Q"]);
  });

  it("still opens an answer saved without an outcome or request id", () => {
    const turns = toTurns([
      question("m1", "Q1"),
      answer("m2", "Cited [1].", { citations, outcome: null, requestId: null }),
      question("m3", "Q2"),
      answer("m4", "Nothing found.", { outcome: null, requestId: null }),
    ]);
    expect(turns.map(({ answer }) => [answer.outcome, answer.requestId])).toEqual([
      ["answered", "m2"],
      ["not_available", "m4"],
    ]);
  });

  it("returns no turns for a conversation with no messages", () => {
    expect(toTurns([])).toEqual([]);
  });
});

describe("DefaultConversationService", () => {
  it("lists with the caller's token and returns the page asked for", async () => {
    const repository = fakeRepository();
    repository.listOwn.mockResolvedValue({ items: [STORED], total: 21 });
    const service = new DefaultConversationService(repository);

    const page = await service.list(SESSION, { page: 2, pageSize: 20 });

    expect(repository.listOwn).toHaveBeenCalledWith("member-jwt", { page: 2, pageSize: 20 });
    expect(page).toEqual({
      items: [{ id: CONVERSATION_ID, title: "What is the fee?", updatedAt: STORED.updatedAt }],
      page: 2,
      pageSize: 20,
      total: 21,
    });
  });

  it("shows a conversation saved without a title as untitled", async () => {
    const repository = fakeRepository();
    repository.listOwn.mockResolvedValue({ items: [{ ...STORED, title: null }], total: 1 });
    const page = await new DefaultConversationService(repository).list(SESSION, {
      page: 1,
      pageSize: 20,
    });
    expect(page.items[0].title).toBe(UNTITLED_CONVERSATION);
  });

  it("opens a conversation with the caller's token, as its turns", async () => {
    const repository = fakeRepository();
    repository.findOwn.mockResolvedValue({
      ...STORED,
      messages: [question("m1", "What is the fee?"), answer("m2", "Paid each semester.")],
    });

    const conversation = await new DefaultConversationService(repository).open(
      CONVERSATION_ID,
      SESSION,
    );

    expect(repository.findOwn).toHaveBeenCalledWith(CONVERSATION_ID, "member-jwt");
    expect(conversation).toMatchObject({ id: CONVERSATION_ID, title: "What is the fee?" });
    expect(conversation.turns).toHaveLength(1);
  });

  it("renames and deletes with the caller's token", async () => {
    const repository = fakeRepository();
    repository.renameOwn.mockResolvedValue({ ...STORED, title: "Fees" });
    repository.deleteOwn.mockResolvedValue();
    const service = new DefaultConversationService(repository);

    expect(await service.rename(CONVERSATION_ID, "Fees", SESSION)).toEqual({
      id: CONVERSATION_ID,
      title: "Fees",
      updatedAt: STORED.updatedAt,
    });
    await service.remove(CONVERSATION_ID, SESSION);

    expect(repository.renameOwn).toHaveBeenCalledWith(CONVERSATION_ID, "Fees", "member-jwt");
    expect(repository.deleteOwn).toHaveBeenCalledWith(CONVERSATION_ID, "member-jwt");
  });

  it.each([
    ["up", 1],
    ["down", -1],
  ] as const)("rates %s as %i, for the session's user", async (rating, stored) => {
    const repository = fakeRepository();
    await new DefaultConversationService(repository).rate({ requestId: "req-1", rating }, SESSION);
    expect(repository.rateOwn).toHaveBeenCalledWith(SESSION.userId, "req-1", stored);
  });
});
