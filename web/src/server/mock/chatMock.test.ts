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
  mockOr,
  mockRating,
  mockRenameConversation,
} from "./chatHandlers";
import { adminState, resetMockAdmin } from "./adminStore";
import { mockRedirect } from "./guard";
import { resetMockChat } from "./chatStore";
import { CONSENT_COOKIE, SESSION_COOKIE, setCookie } from "./session";

const env = vi.hoisted(() => ({
  MOCK_AUTH_ENABLED: true,
  MOCK_CHAT_ENABLED: true,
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
      method: body && method === "GET" ? "POST" : method,
      headers: { cookie },
      body: body && JSON.stringify(body),
    }),
  );
const ask = (question: string) => call(mockChat, "/api/chat", consented(), { question });

beforeEach(() => {
  env.MOCK_AUTH_ENABLED = true;
  env.MOCK_CHAT_ENABLED = true;
  mockDelays.answer = 0;
  mockDelays.word = 0;
  resetMockChat();
  resetMockAdmin();
});

const ALL: Handler[] = [
  mockChat,
  mockListConversations,
  mockGetConversation,
  mockDeleteConversation,
  mockRenameConversation,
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
  it.each(["What does the team do?", "ban cong nghe lam gi", "Show a #table", "#weather"])(
    "matches the answer contract for %s",
    async (question) => {
      expect(chatAnswerDtoSchema.safeParse(await (await ask(question)).json()).success).toBe(true);
    },
  );

  it.each([
    ["#error", 503],
    ["#maintenance", 404],
    ["#expired", 401],
  ])("answers %s with %i", async (question, status) => {
    expect((await ask(question)).status).toBe(status);
  });

  it("breaks a stream once, then finishes it on retry", async () => {
    expect(await (await ask("#broken")).text()).not.toContain('"done"');
    expect(await (await ask("#broken")).text()).toContain('"done"');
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

  it("renames only the person's own conversation, and keeps its place", async () => {
    const list = async () =>
      conversationListDtoSchema.parse(
        await (await call(mockListConversations, "/api/conversations", consented())).json(),
      ).items;
    const [first, second] = await list();
    const rename = (id: string, body: object) =>
      call(mockRenameConversation, `/api/conversations/${id}`, consented(), body, "PATCH");

    const renamed = await rename(second.id, { title: "  Budget notes  " });
    await expect(renamed.json()).resolves.toEqual({ ...second, title: "Budget notes" });
    expect((await list()).map((item) => item.id)).toEqual(
      expect.arrayContaining([first.id, second.id]),
    );
    expect((await list())[1].title).toBe("Budget notes");

    expect((await rename(second.id, { title: "   " })).status).toBe(400);
    expect((await rename(second.id, { title: "x".repeat(101) })).status).toBe(400);
    expect((await rename("not-mine", { title: "Taken" })).status).toBe(404);
  });

  it("says nothing about a source it does not allow", async () => {
    const response = await call(mockCitation, "/api/citations/unknown", consented());
    await expect(response.json()).resolves.toEqual({ available: false });
  });
});

describe("with the real chat switched in (MOCK_CHAT_ENABLED=false)", () => {
  beforeEach(() => {
    env.MOCK_CHAT_ENABLED = false;
  });

  it("hands the question to the real route", async () => {
    const real = vi.fn(async () => Response.json({ from: "real" }));
    const response = await call(mockOr(mockChat, real), "/api/chat", "", { question: "Hi" });
    await expect(response.json()).resolves.toEqual({ from: "real" });
  });

  it("shows no made-up history, and says that sources and ratings are not built", async () => {
    const list = await call(mockListConversations, "/api/conversations", consented());
    await expect(list.json()).resolves.toMatchObject({ items: [], total: 0 });
    for (const handler of [mockCitation, mockRating, mockGetConversation, mockRenameConversation]) {
      expect((await call(handler, "/api/x/y", consented(), { x: 1 })).status).toBe(501);
    }
  });
});

describe("ordinary questions never trigger a test state", () => {
  it.each([
    "what is the maintenance process of the club?",
    "report an error in a budget",
    "is the offer expired?",
    "show the table of weather data",
  ])("answers %s normally", async (question) => {
    const response = await ask(question);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ outcome: "answered" });
  });
});

describe("a deactivated account", () => {
  it("is refused on its next request, whatever its cookie says", async () => {
    const user = adminState().users.find((item) => item.email === "member@example.com");
    expect((await ask("Hi")).status).toBe(200);
    user!.status = "deactivated";
    expect((await ask("Hi")).status).toBe(401);
    expect(mockRedirect("/chat", consented())).toBe("/sign-in");
  });
});
