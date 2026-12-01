// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { chatAnswerDtoSchema } from "@/contracts/chat.dto";
import { conversationListDtoSchema } from "@/contracts/conversations.dto";
import { withErrorHandler, type Handler } from "@/server/middlewares/withErrorHandler";
import {
  mockChat,
  mockCitation,
  mockDelays,
  mockDeleteConversation,
  mockGetConversation,
  mockListConversations,
  mockRating,
} from "./chatHandlers";
import { resetMockChat } from "./chatStore";
import { CONSENT_COOKIE, SESSION_COOKIE, setCookie } from "./session";

const env = vi.hoisted(() => ({
  MOCK_AUTH_ENABLED: true,
  NODE_ENV: "development",
  SUPABASE_SECRET_KEY: "test-secret",
  MOCK_AUTH_ACCOUNTS: JSON.stringify([
    { email: "member@example.com", password: "member-test-pass", role: "member" },
  ]),
}));
vi.mock("@/server/config/env", () => ({ getEnv: () => env }));

const pair = (value: string) => value.split(";")[0];
const signedIn = () => pair(setCookie(SESSION_COOKIE, "member@example.com"));
const consented = () => `${signedIn()}; ${pair(setCookie(CONSENT_COOKIE, ["member@example.com"]))}`;

const call = (handler: Handler, path: string, cookie: string, body?: object, method = "GET") =>
  withErrorHandler(handler)(
    new Request(`http://localhost${path}`, {
      method: body ? "POST" : method,
      headers: { cookie },
      body: body && JSON.stringify(body),
    }),
  );
const ask = (question: string) => call(mockChat, "/api/chat", consented(), { question });

beforeEach(() => {
  env.MOCK_AUTH_ENABLED = true;
  mockDelays.answer = 0;
  mockDelays.word = 0;
  resetMockChat();
});

const ALL: Handler[] = [
  mockChat,
  mockListConversations,
  mockGetConversation,
  mockDeleteConversation,
  mockCitation,
  mockRating,
];

describe("mock chat permissions", () => {
  it.each([
    ["without a session", () => "", 401],
    ["before the notice is accepted", signedIn, 403],
  ])("refuses every route %s", async (_label, cookie, status) => {
    for (const handler of ALL) {
      expect((await call(handler, "/api/x", cookie(), { question: "Hi" })).status).toBe(status);
    }
  });

  it("does not exist when the mock is off", async () => {
    env.MOCK_AUTH_ENABLED = false;
    for (const handler of ALL) {
      expect((await call(handler, "/api/x", consented())).status).toBe(404);
    }
  });
});

describe("mock chat answers", () => {
  it.each(["What does the team do?", "ban cong nghe lam gi", "Show a table", "weather"])(
    "matches the answer contract for %s",
    async (question) => {
      expect(chatAnswerDtoSchema.safeParse(await (await ask(question)).json()).success).toBe(true);
    },
  );

  it.each([
    ["error", 503],
    ["maintenance", 404],
    ["expired", 401],
  ])("answers %s with %i", async (question, status) => {
    expect((await ask(question)).status).toBe(status);
  });

  it("breaks a stream once, then finishes it on retry", async () => {
    expect(await (await ask("broken")).text()).not.toContain('"done"');
    expect(await (await ask("broken")).text()).toContain('"done"');
  });

  it("keeps a new conversation in the history until it is deleted", async () => {
    const { conversationId } = await (await ask("A new question")).json();
    const list = conversationListDtoSchema.parse(
      await (await call(mockListConversations, "/api/conversations", consented())).json(),
    );
    expect(list.items[0].id).toBe(conversationId);
    const path = `/api/conversations/${conversationId}`;
    const removed = await call(mockDeleteConversation, path, consented(), undefined, "DELETE");
    expect(removed.status).toBe(204);
    expect((await call(mockGetConversation, path, consented())).status).toBe(404);
  });

  it("says nothing about a source it does not allow", async () => {
    const response = await call(mockCitation, "/api/citations/unknown", consented());
    await expect(response.json()).resolves.toEqual({ available: false });
  });
});
