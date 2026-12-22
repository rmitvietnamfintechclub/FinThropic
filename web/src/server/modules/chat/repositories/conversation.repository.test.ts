import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/server/config/database.types";
import { ConversationNotFoundError } from "../errors";
import type { ChatTurn } from "../interfaces/chat.interface";
import { SupabaseConversationRepository } from "./conversation.repository";

type Answer = { data: unknown; error: { message: string; code?: string } | null };

const CONVERSATION_ID = "5f0c2d7e-8b1a-4c3d-9e2f-0a1b2c3d4e5f";
const CHUNK_ID = "0b7c1a52-9a3e-4f43-8d0e-6f1d2c3b4a51";

// A fake client: every query method records its call and returns the same builder; maybeSingle and
// rpc end the chain with the answer the test gives.
function fakeClient(answer: Answer) {
  const calls: { method: string; args: unknown[] }[] = [];
  const builder = {
    from: (...args: unknown[]) => record("from", args),
    select: (...args: unknown[]) => record("select", args),
    eq: (...args: unknown[]) => record("eq", args),
    order: (...args: unknown[]) => record("order", args),
    limit: (...args: unknown[]) => record("limit", args),
    maybeSingle: async () => (calls.push({ method: "maybeSingle", args: [] }), answer),
    rpc: async (...args: unknown[]) => (calls.push({ method: "rpc", args }), answer),
  };
  function record(method: string, args: unknown[]) {
    calls.push({ method, args });
    return builder;
  }
  return { client: builder as unknown as SupabaseClient<Database>, calls };
}

/** The repository with a user client and an admin client, recording which one each call used. */
function repository(answer: Answer) {
  const user = fakeClient(answer);
  const admin = fakeClient(answer);
  const tokens: string[] = [];
  const repo = new SupabaseConversationRepository(
    (accessToken) => (tokens.push(accessToken), user.client),
    () => admin.client,
  );
  return { repo, user, admin, tokens };
}

const turn: ChatTurn = {
  userId: "u-member",
  title: "What is the fee?",
  question: "What is the fee?",
  answer: "Paid each semester [1].",
  citations: [{ number: 1, chunkId: CHUNK_ID, documentName: "Club handbook", page: 3 }],
  outcome: "answered",
  requestId: "req-1",
};

describe("SupabaseConversationRepository.assertOwn", () => {
  it("reads the conversation with the caller's own token, so Row Level Security decides", async () => {
    const { repo, user, admin, tokens } = repository({
      data: { id: CONVERSATION_ID },
      error: null,
    });
    await repo.assertOwn(CONVERSATION_ID, "member-jwt");

    expect(tokens).toEqual(["member-jwt"]);
    expect(user.calls).toEqual([
      { method: "from", args: ["conversations"] },
      { method: "select", args: ["id"] },
      { method: "eq", args: ["id", CONVERSATION_ID] },
      { method: "maybeSingle", args: [] },
    ]);
    expect(admin.calls).toEqual([]);
  });

  it("throws ConversationNotFoundError when the caller cannot see it (someone else's, or gone)", async () => {
    const { repo } = repository({ data: null, error: null });
    await expect(repo.assertOwn(CONVERSATION_ID, "member-jwt")).rejects.toBeInstanceOf(
      ConversationNotFoundError,
    );
  });

  it("fails as an error, not a 404, when the database cannot answer", async () => {
    const { repo } = repository({ data: null, error: { message: "connection refused" } });
    await expect(repo.assertOwn(CONVERSATION_ID, "member-jwt")).rejects.toThrow(
      "conversations read failed: connection refused",
    );
  });
});

describe("SupabaseConversationRepository.saveTurn", () => {
  it("starts a conversation through save_chat_turn with the admin client, never the user's", async () => {
    const { repo, user, admin, tokens } = repository({ data: CONVERSATION_ID, error: null });

    expect(await repo.saveTurn(turn)).toBe(CONVERSATION_ID);
    expect(tokens).toEqual([]);
    expect(user.calls).toEqual([]);
    expect(admin.calls).toEqual([
      {
        method: "rpc",
        args: [
          "save_chat_turn",
          {
            p_user_id: "u-member",
            p_question: "What is the fee?",
            p_answer: "Paid each semester [1].",
            p_citations: turn.citations,
            p_outcome: "answered",
            p_request_id: "req-1",
            p_title: "What is the fee?",
          },
        ],
      },
    ]);
  });

  it("adds to an existing conversation by id, without a title", async () => {
    const { repo, admin } = repository({ data: CONVERSATION_ID, error: null });
    await repo.saveTurn({ ...turn, conversationId: CONVERSATION_ID });

    const [, args] = admin.calls[0].args as [string, Record<string, unknown>];
    expect(args.p_conversation_id).toBe(CONVERSATION_ID);
    expect(args).not.toHaveProperty("p_title");
  });

  it("throws ConversationNotFoundError when save_chat_turn finds no such conversation (P0002)", async () => {
    const { repo } = repository({
      data: null,
      error: { message: "conversation not found for this user", code: "P0002" },
    });
    await expect(
      repo.saveTurn({ ...turn, conversationId: CONVERSATION_ID }),
    ).rejects.toBeInstanceOf(ConversationNotFoundError);
  });

  it("fails as an error on any other database error", async () => {
    const { repo } = repository({
      data: null,
      error: { message: "check violation", code: "23514" },
    });
    await expect(repo.saveTurn(turn)).rejects.toThrow("save_chat_turn failed: check violation");
  });
});

// Chat history (#401) -------------------------------------------------------------------------

type QueryAnswer = Answer & { count?: number | null };

// A fake client for chained queries: every method records its call and returns the same builder.
// Each query ends either with maybeSingle or by being awaited, and takes the next answer in order.
function queuedClient(answers: QueryAnswer[]) {
  const calls: { method: string; args: unknown[] }[] = [];
  const next = () => answers.shift() ?? { data: null, error: { message: "no answer left" } };
  const builder: Record<string, unknown> = {
    maybeSingle: async () => (calls.push({ method: "maybeSingle", args: [] }), next()),
    then: (resolve: (value: QueryAnswer) => unknown) => resolve(next()),
  };
  for (const method of ["from", "select", "eq", "order", "limit", "range", "update", "delete"]) {
    builder[method] = (...args: unknown[]) => (calls.push({ method, args }), builder);
  }
  return { client: builder as unknown as SupabaseClient<Database>, calls };
}

function historyRepository(...answers: QueryAnswer[]) {
  const user = queuedClient(answers);
  const tokens: string[] = [];
  const adminCalls: string[] = [];
  const repo = new SupabaseConversationRepository(
    (accessToken) => (tokens.push(accessToken), user.client),
    () => (adminCalls.push("admin"), user.client),
  );
  return { repo, user, tokens, adminCalls };
}

const ROW = {
  id: CONVERSATION_ID,
  title: "What is the fee?",
  updated_at: "2026-12-14T08:00:00+00:00",
};
const STORED = { id: CONVERSATION_ID, title: "What is the fee?", updatedAt: ROW.updated_at };

describe("SupabaseConversationRepository.listOwn", () => {
  it("reads one page of the caller's own, newest first, with their token", async () => {
    const { repo, user, tokens, adminCalls } = historyRepository({
      data: [ROW],
      error: null,
      count: 21,
    });

    expect(await repo.listOwn("member-jwt", { page: 2, pageSize: 20 })).toEqual({
      items: [STORED],
      total: 21,
    });
    expect(tokens).toEqual(["member-jwt"]);
    expect(adminCalls).toEqual([]);
    expect(user.calls).toEqual([
      { method: "from", args: ["conversations"] },
      { method: "select", args: ["id, title, updated_at", { count: "exact" }] },
      { method: "order", args: ["updated_at", { ascending: false }] },
      { method: "order", args: ["id", { ascending: false }] },
      { method: "range", args: [20, 39] },
    ]);
  });

  it("answers a page after the last one with no rows and the real total", async () => {
    const { repo, user } = historyRepository(
      { data: null, error: { message: "Requested range not satisfiable", code: "PGRST103" } },
      { data: null, error: null, count: 3 },
    );

    expect(await repo.listOwn("member-jwt", { page: 5, pageSize: 20 })).toEqual({
      items: [],
      total: 3,
    });
    expect(user.calls.at(-1)).toEqual({
      method: "select",
      args: ["id", { count: "exact", head: true }],
    });
  });

  it("fails as an error when the database cannot answer", async () => {
    const { repo } = historyRepository({ data: null, error: { message: "connection refused" } });
    await expect(repo.listOwn("member-jwt", { page: 1, pageSize: 20 })).rejects.toThrow(
      "conversations read failed: connection refused",
    );
  });
});

describe("SupabaseConversationRepository.findOwn", () => {
  const MESSAGE_ROWS = [
    {
      id: "m1",
      role: "user",
      content: "What is the fee?",
      citations: [],
      rating: null,
      outcome: null,
      request_id: null,
    },
    {
      id: "m2",
      role: "assistant",
      content: "Paid each semester [1].",
      citations: turn.citations,
      rating: 1,
      outcome: "answered",
      request_id: "req-1",
    },
  ];

  it("reads the conversation, then its messages oldest first, with the caller's token", async () => {
    const { repo, user, tokens, adminCalls } = historyRepository(
      { data: ROW, error: null },
      { data: MESSAGE_ROWS, error: null },
    );

    const found = await repo.findOwn(CONVERSATION_ID, "member-jwt");

    expect(found).toEqual({
      ...STORED,
      messages: [
        {
          id: "m1",
          role: "user",
          content: "What is the fee?",
          citations: [],
          rating: null,
          outcome: null,
          requestId: null,
        },
        {
          id: "m2",
          role: "assistant",
          content: "Paid each semester [1].",
          citations: turn.citations,
          rating: 1,
          outcome: "answered",
          requestId: "req-1",
        },
      ],
    });
    expect(tokens).toEqual(["member-jwt"]);
    expect(adminCalls).toEqual([]);
    expect(user.calls.slice(4)).toEqual([
      { method: "from", args: ["messages"] },
      // Only the columns a member may read: a monitoring column, or *, would be refused (42501).
      { method: "select", args: ["id, role, content, citations, rating, outcome, request_id"] },
      { method: "eq", args: ["conversation_id", CONVERSATION_ID] },
      { method: "order", args: ["created_at", { ascending: true }] },
      { method: "order", args: ["id", { ascending: true }] },
    ]);
  });

  it("throws ConversationNotFoundError, and reads no message, when it is not the caller's", async () => {
    const { repo, user } = historyRepository({ data: null, error: null });
    await expect(repo.findOwn(CONVERSATION_ID, "member-jwt")).rejects.toBeInstanceOf(
      ConversationNotFoundError,
    );
    expect(user.calls.some((call) => call.args[0] === "messages")).toBe(false);
  });

  it("fails as an error when the messages cannot be read", async () => {
    const { repo } = historyRepository(
      { data: ROW, error: null },
      { data: null, error: { message: "permission denied for table messages" } },
    );
    await expect(repo.findOwn(CONVERSATION_ID, "member-jwt")).rejects.toThrow(
      "messages read failed: permission denied for table messages",
    );
  });
});

describe("SupabaseConversationRepository.renameOwn and deleteOwn", () => {
  it("changes only the title, with the caller's token, and returns the row", async () => {
    const { repo, user, tokens, adminCalls } = historyRepository({
      data: { ...ROW, title: "Fees" },
      error: null,
    });

    expect(await repo.renameOwn(CONVERSATION_ID, "Fees", "member-jwt")).toEqual({
      ...STORED,
      title: "Fees",
    });
    expect(tokens).toEqual(["member-jwt"]);
    expect(adminCalls).toEqual([]);
    expect(user.calls).toEqual([
      { method: "from", args: ["conversations"] },
      { method: "update", args: [{ title: "Fees" }] },
      { method: "eq", args: ["id", CONVERSATION_ID] },
      { method: "select", args: ["id, title, updated_at"] },
      { method: "maybeSingle", args: [] },
    ]);
  });

  it("deletes with the caller's token", async () => {
    const { repo, user, tokens, adminCalls } = historyRepository({
      data: { id: CONVERSATION_ID },
      error: null,
    });

    await repo.deleteOwn(CONVERSATION_ID, "member-jwt");

    expect(tokens).toEqual(["member-jwt"]);
    expect(adminCalls).toEqual([]);
    expect(user.calls).toEqual([
      { method: "from", args: ["conversations"] },
      { method: "delete", args: [] },
      { method: "eq", args: ["id", CONVERSATION_ID] },
      { method: "select", args: ["id"] },
      { method: "maybeSingle", args: [] },
    ]);
  });

  it.each([
    [
      "rename",
      (repo: SupabaseConversationRepository) =>
        repo.renameOwn(CONVERSATION_ID, "Fees", "member-jwt"),
    ],
    [
      "delete",
      (repo: SupabaseConversationRepository) => repo.deleteOwn(CONVERSATION_ID, "member-jwt"),
    ],
  ] as const)(
    "throws ConversationNotFoundError on a %s that changed no row (someone else's, or gone)",
    async (_action, act) => {
      const { repo } = historyRepository({ data: null, error: null });
      await expect(act(repo)).rejects.toBeInstanceOf(ConversationNotFoundError);
    },
  );

  it("fails as an error, not a 404, when the database cannot answer", async () => {
    const { repo } = historyRepository({ data: null, error: { message: "connection refused" } });
    await expect(repo.deleteOwn(CONVERSATION_ID, "member-jwt")).rejects.toThrow(
      "conversations delete failed: connection refused",
    );
  });
});

it("reads the last REWRITE_HISTORY_TURNS turns with answers chronologically using the caller token", async () => {
  const newestFirstRows = [
    { role: "assistant", content: "Second answer" },
    { role: "user", content: "Second question" },
    { role: "assistant", content: "First answer" },
    { role: "user", content: "First question" },
  ];
  const { repo, user, tokens, adminCalls } = historyRepository({
    data: newestFirstRows,
    error: null,
  });

  const history = await repo.recentHistory(CONVERSATION_ID, "member-jwt");

  expect(history).toEqual([
    { role: "user", text: "First question" },
    { role: "assistant", text: "First answer" },
    { role: "user", text: "Second question" },
    { role: "assistant", text: "Second answer" },
  ]);
  expect(tokens).toEqual(["member-jwt"]);
  expect(adminCalls).toEqual([]);
  expect(user.calls).toEqual([
    { method: "from", args: ["messages"] },
    { method: "select", args: ["role, content"] },
    { method: "eq", args: ["conversation_id", CONVERSATION_ID] },
    { method: "order", args: ["created_at", { ascending: false }] },
    { method: "order", args: ["id", { ascending: false }] },
    { method: "limit", args: [6] },
  ]);
});

it("returns empty history cleanly when maxTurns <= 0 or non-integer, filters invalid rows, handles null data, and fails loudly on DB error", async () => {
  const emptyRepo = historyRepository({ data: [], error: null });
  expect(await emptyRepo.repo.recentHistory(CONVERSATION_ID, "member-jwt", 0)).toEqual([]);
  expect(await emptyRepo.repo.recentHistory(CONVERSATION_ID, "member-jwt", Number.NaN)).toEqual([]);
  expect(emptyRepo.user.calls).toEqual([]);

  const nullRepo = historyRepository({ data: null, error: null });
  expect(await nullRepo.repo.recentHistory(CONVERSATION_ID, "member-jwt")).toEqual([]);

  const filteredRepo = historyRepository({
    data: [
      { role: "assistant", content: "  " },
      { role: "system", content: "System instruction" },
      { role: "assistant", content: "Valid answer" },
      { role: "user", content: "Valid question" },
    ],
    error: null,
  });
  expect(await filteredRepo.repo.recentHistory(CONVERSATION_ID, "member-jwt")).toEqual([
    { role: "user", text: "Valid question" },
    { role: "assistant", text: "Valid answer" },
  ]);

  const failingRepo = historyRepository({
    data: null,
    error: { message: "connection refused" },
  });
  await expect(failingRepo.repo.recentHistory(CONVERSATION_ID, "member-jwt")).rejects.toThrow(
    "messages history read failed: connection refused",
  );
});

describe("SupabaseConversationRepository.rateOwn", () => {
  it("rates through rate_answer with the admin client and the given user id", async () => {
    const { repo, admin, tokens } = repository({ data: true, error: null });
    await repo.rateOwn("u-member", "req-1", -1);
    expect(tokens).toEqual([]);
    expect(admin.calls).toEqual([
      {
        method: "rpc",
        args: ["rate_answer", { p_user_id: "u-member", p_request_id: "req-1", p_rating: -1 }],
      },
    ]);
  });

  it("is not found when that person has no such answer, and an error when the database fails", async () => {
    await expect(
      repository({ data: false, error: null }).repo.rateOwn("u-member", "req-9", 1),
    ).rejects.toBeInstanceOf(ConversationNotFoundError);
    await expect(
      repository({ data: null, error: { message: "down" } }).repo.rateOwn("u-member", "req-1", 1),
    ).rejects.toThrow("down");
  });
});
