import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/server/modules/auth";

// Permission test for POST /api/chat (#108 AC2: no chat before the privacy notice is accepted),
// through the real route file and its real wrappers. Only the doors behind them are faked: who is
// signed in (auth), the chat controller (so a test can see whether it ran), the CHAT_API_ENABLED
// gate (on here) and the local mock (off here).
const fakes = vi.hoisted(() => ({
  session: null as Session | null,
  reached: 0,
}));

vi.mock("@/server/modules/auth", () => ({
  authService: { getSession: async () => fakes.session },
}));

vi.mock("@/server/mock/chatHandlers", () => ({
  mockOr: (_mock: unknown, real: unknown) => real,
  mockChat: async () => new Response("the mock must not answer", { status: 500 }),
}));

vi.mock("@/server/modules/chat", () => ({
  CHAT_ALLOWED_ROLES: ["member", "ebmb", "admin"],
  chatController: async () => (fakes.reached++, Response.json({ ok: true })),
  withChatApiEnabled: (handler: unknown) => handler,
}));

const { POST } = await import("./route");

const sessionWith = (consentAt: string | null | undefined): Session => ({
  userId: "u1",
  role: "member",
  accessToken: "tok",
  consentAt,
});
const ask = () =>
  POST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json", "x-request-id": "req-1" },
      body: JSON.stringify({ question: "What is the fee?" }),
    }),
  );

beforeEach(() => {
  fakes.session = null;
  fakes.reached = 0;
});

describe("POST /api/chat consent", () => {
  it.each([
    ["not accepted (null)", null],
    ["not known (left out)", undefined],
  ])(
    "refuses a member whose consent is %s with 403 and never answers",
    async (_case, consentAt) => {
      fakes.session = sessionWith(consentAt);
      const response = await ask();
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: "consent_required", requestId: "req-1" });
      expect(fakes.reached).toBe(0);
    },
  );

  it("refuses a signed-out caller with 401 first", async () => {
    const response = await ask();
    expect(response.status).toBe(401);
    expect(fakes.reached).toBe(0);
  });

  it("answers a member who accepted the notice", async () => {
    fakes.session = sessionWith("2026-12-09T06:50:35.123Z");
    const response = await ask();
    expect(response.status).toBe(200);
    expect(fakes.reached).toBe(1);
  });
});
