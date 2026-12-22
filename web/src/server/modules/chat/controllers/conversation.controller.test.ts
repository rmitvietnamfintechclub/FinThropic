import { describe, expect, it, vi } from "vitest";
import {
  conversationDtoSchema,
  conversationListDtoSchema,
  renameConversationResponseDtoSchema,
} from "@/contracts/conversations.dto";
import { type AuthedHandler, createWithAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { withRole } from "@/server/middlewares/withRole";
import type { Session } from "@/server/modules/auth";
import { CHAT_ALLOWED_ROLES } from "../constants/chat.constants";
import { ConversationNotFoundError } from "../errors";
import type { Conversation, ConversationService } from "../interfaces/chat.interface";
import { createConversationController } from "./conversation.controller";

const CONVERSATION_ID = "5f0c2d7e-8b1a-4c3d-9e2f-0a1b2c3d4e5f";
const OTHER_MEMBERS_ID = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const CHUNK_ID = "0b7c1a52-9a3e-4f43-8d0e-6f1d2c3b4a51";
const MEMBER_SESSION: Session = { userId: "u-member", role: "member", accessToken: "member-jwt" };
const SUMMARY = {
  id: CONVERSATION_ID,
  title: "What is the fee?",
  updatedAt: "2026-12-14T08:00:00.000Z",
};

const CONVERSATION: Conversation = {
  id: CONVERSATION_ID,
  title: "What is the fee?",
  turns: [
    {
      question: "What is the fee?",
      answer: {
        text: "Paid each semester [1].",
        citations: [{ number: 1, chunkId: CHUNK_ID, documentName: "Club handbook", page: 3 }],
        outcome: "answered",
        requestId: "req-first",
      },
      rating: "up",
    },
    {
      question: "Who won in 1998?",
      answer: {
        text: "Not in the documents.",
        citations: [],
        outcome: "not_available",
        requestId: "req-second",
      },
      rating: null,
    },
  ],
};

/** Every id but the caller's own conversation is "not found", as the database answers it. */
function fakeService() {
  const own = (id: string) => {
    if (id !== CONVERSATION_ID) throw new ConversationNotFoundError();
  };
  return {
    list: vi.fn<ConversationService["list"]>(async (_session, page) => ({
      items: [SUMMARY],
      ...page,
      total: 1,
    })),
    open: vi.fn<ConversationService["open"]>(async (id) => (own(id), CONVERSATION)),
    rename: vi.fn<ConversationService["rename"]>(
      async (id, title) => (own(id), { ...SUMMARY, title }),
    ),
    remove: vi.fn<ConversationService["remove"]>(async (id) => own(id)),
    rate: vi.fn<ConversationService["rate"]>(async ({ requestId }) => {
      if (requestId !== "req-first") throw new ConversationNotFoundError();
    }),
  };
}

type Action = "list" | "open" | "rename" | "remove" | "rate";

/** The route stack as Next.js runs it: error handler -> auth -> role -> controller. */
function route(action: Action, session: Session | null = MEMBER_SESSION) {
  const service = fakeService();
  const withAuth = createWithAuth({ getSession: vi.fn().mockResolvedValue(session) });
  const handler: AuthedHandler = createConversationController(service)[action];
  return { handler: withErrorHandler(withAuth(withRole(CHAT_ALLOWED_ROLES, handler))), service };
}

const BASE = "http://localhost/api/conversations";
const request = (path: string, init: RequestInit = {}) =>
  new Request(`${BASE}${path}`, { ...init, headers: { "x-request-id": "req-1", ...init.headers } });
const patch = (id: string, body: unknown) =>
  request(`/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("conversation routes without a session", () => {
  it.each([
    ["list", request("")],
    ["open", request(`/${CONVERSATION_ID}`)],
    ["rename", patch(CONVERSATION_ID, { title: "Fees" })],
    ["remove", request(`/${CONVERSATION_ID}`, { method: "DELETE" })],
  ] as const)("%s answers 401 and never calls the service", async (action, req) => {
    const { handler, service } = route(action, null);
    const response = await handler(req);

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "unauthenticated", requestId: "req-1" });
    for (const method of Object.values(service)) expect(method).not.toHaveBeenCalled();
  });
});

describe("another member's conversation", () => {
  it.each([
    ["open", request(`/${OTHER_MEMBERS_ID}`)],
    ["rename", patch(OTHER_MEMBERS_ID, { title: "Mine now" })],
    ["remove", request(`/${OTHER_MEMBERS_ID}`, { method: "DELETE" })],
  ] as const)("%s answers 404 not_found, like an id that does not exist", async (action, req) => {
    const response = await route(action).handler(req);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not_found", requestId: "req-1" });
  });

  it.each([
    ["open", request("/not-a-uuid")],
    ["rename", patch("not-a-uuid", { title: "Fees" })],
    ["remove", request("/%E0%A4%A", { method: "DELETE" })],
  ] as const)(
    "%s answers 400 for an id that is not a uuid, before the service",
    async (action, req) => {
      const { handler, service } = route(action);
      const response = await handler(req);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "invalid_request", requestId: "req-1" });
      expect(service[action]).not.toHaveBeenCalled();
    },
  );
});

describe("GET /api/conversations", () => {
  it("returns the first page of 20 by default, with the caller's session, never cached", async () => {
    const { handler, service } = route("list");
    const response = await handler(request(""));

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(service.list).toHaveBeenCalledWith(MEMBER_SESSION, { page: 1, pageSize: 20 });
    expect(conversationListDtoSchema.parse(await response.json())).toEqual({
      items: [SUMMARY],
      page: 1,
      pageSize: 20,
      total: 1,
    });
  });

  it("passes the page asked for", async () => {
    const { handler, service } = route("list");
    await handler(request("?page=3&pageSize=5"));
    expect(service.list).toHaveBeenCalledWith(MEMBER_SESSION, { page: 3, pageSize: 5 });
  });

  it.each(["?page=0", "?pageSize=101", "?page=abc"])("answers 400 for %s", async (query) => {
    const { handler, service } = route("list");
    expect((await handler(request(query))).status).toBe(400);
    expect(service.list).not.toHaveBeenCalled();
  });
});

describe("GET /api/conversations/:id", () => {
  it("returns each turn's answer as POST /api/chat returned it, never cached", async () => {
    const { handler, service } = route("open");
    const response = await handler(request(`/${CONVERSATION_ID}`));

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(service.open).toHaveBeenCalledWith(CONVERSATION_ID, MEMBER_SESSION);
    const body = conversationDtoSchema.parse(await response.json());
    expect(body.turns.map((turn) => turn.answer)).toEqual([
      { ...CONVERSATION.turns[0].answer, conversationId: CONVERSATION_ID },
      { ...CONVERSATION.turns[1].answer, conversationId: CONVERSATION_ID },
    ]);
    expect(body.turns.map((turn) => turn.rating)).toEqual(["up", null]);
  });
});

describe("PATCH /api/conversations/:id", () => {
  it("renames with the trimmed title and returns the row as the list shows it", async () => {
    const { handler, service } = route("rename");
    const response = await handler(patch(CONVERSATION_ID, { title: "  Fees  " }));

    expect(response.status).toBe(200);
    expect(service.rename).toHaveBeenCalledWith(CONVERSATION_ID, "Fees", MEMBER_SESSION);
    expect(renameConversationResponseDtoSchema.parse(await response.json())).toEqual({
      ...SUMMARY,
      title: "Fees",
    });
  });

  it.each([
    ["an empty title", { title: "   " }],
    ["a title over 100 characters", { title: "x".repeat(101) }],
    ["no title", {}],
    ["a body that is not JSON", "{not json"],
  ])("answers 400 for %s", async (_case, body) => {
    const { handler, service } = route("rename");
    const response = await handler(patch(CONVERSATION_ID, body));
    expect(response.status).toBe(400);
    expect(service.rename).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/conversations/:id", () => {
  it("answers 204 with no body", async () => {
    const { handler, service } = route("remove");
    const response = await handler(request(`/${CONVERSATION_ID}`, { method: "DELETE" }));

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(service.remove).toHaveBeenCalledWith(CONVERSATION_ID, MEMBER_SESSION);
  });
});

describe("POST /api/ratings", () => {
  const rate = (body: unknown) => {
    const { handler, service } = route("rate");
    const request = new Request("http://localhost/api/ratings", {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
    return { response: handler(request), service };
  };

  it("saves the rating for the caller of the session and answers 204", async () => {
    const { response, service } = rate({ requestId: "req-first", rating: "up", userId: "u-other" });
    expect((await response).status).toBe(204);
    expect(service.rate).toHaveBeenCalledWith(
      { requestId: "req-first", rating: "up" },
      MEMBER_SESSION,
    );
  });

  it("answers 404 for an answer that is not the caller's", async () => {
    expect((await rate({ requestId: "req-other", rating: "down" }).response).status).toBe(404);
  });

  it.each([{ requestId: "req-first", rating: "meh" }, { rating: "up" }, "not json"])(
    "answers 400 for %j, and saves nothing",
    async (body) => {
      const { response, service } = rate(body);
      expect((await response).status).toBe(400);
      expect(service.rate).not.toHaveBeenCalled();
    },
  );
});
