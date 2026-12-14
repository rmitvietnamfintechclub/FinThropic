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
