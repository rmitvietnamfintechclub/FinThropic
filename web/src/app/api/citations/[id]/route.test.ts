import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/server/modules/auth";

// Permission test for GET /api/citations/:id (#108: a passage is part of using the chat, so it needs
// the privacy notice accepted), through the real route file and its real wrappers. Only the doors
// behind them are faked: who is signed in (auth), the citation controller, and the local mock (off).
const fakes = vi.hoisted(() => ({
  session: null as Session | null,
  reached: 0,
}));

vi.mock("@/server/modules/auth", () => ({
  authService: { getSession: async () => fakes.session },
}));

vi.mock("@/server/mock/chatHandlers", () => ({
  mockOr: (_mock: unknown, real: unknown) => real,
  mockCitation: async () => new Response("the mock must not answer", { status: 500 }),
}));

vi.mock("@/server/modules/documents", () => ({
  CITATION_ALLOWED_ROLES: ["member", "ebmb", "admin"],
  citationController: async () => (fakes.reached++, Response.json({ available: false })),
}));

const { GET } = await import("./route");

const open = () =>
  GET(
    new Request("http://localhost/api/citations/0b7c1a52-9a3e-4f43-8d0e-6f1d2c3b4a51", {
      headers: { "x-request-id": "req-1" },
    }),
  );
const sessionWith = (consentAt: string | null): Session => ({
  userId: "u1",
  role: "member",
  accessToken: "tok",
  consentAt,
});

beforeEach(() => {
  fakes.session = null;
  fakes.reached = 0;
});

describe("GET /api/citations/:id consent", () => {
  it("refuses a member who has not accepted the notice with 403 and reads no passage", async () => {
    fakes.session = sessionWith(null);
    const response = await open();
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "consent_required", requestId: "req-1" });
    expect(fakes.reached).toBe(0);
  });

  it("refuses a signed-out caller with 401", async () => {
    expect((await open()).status).toBe(401);
    expect(fakes.reached).toBe(0);
  });

  it("opens the passage for a member who accepted", async () => {
    fakes.session = sessionWith("2026-12-09T06:50:35.123Z");
    expect((await open()).status).toBe(200);
    expect(fakes.reached).toBe(1);
  });
});
