import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/server/modules/auth";

// Permission test for the history routes (#401), through the real route files and their real
// wrappers. Only the doors behind the wrappers are faked: who is signed in (auth), the chat module's
// controller (so a test can see whether it ran), and the local mock, which is off here.
const fakes = vi.hoisted(() => ({
  session: null as Session | null,
  reached: [] as string[],
}));

vi.mock("@/server/modules/auth", () => ({
  authService: { getSession: async () => fakes.session },
}));

vi.mock("@/server/mock/chatHandlers", () => {
  const unused = async () => new Response("the mock must not answer", { status: 500 });
  return {
    mockOr: (_mock: unknown, real: unknown) => real,
    mockListConversations: unused,
    mockGetConversation: unused,
    mockRenameConversation: unused,
    mockDeleteConversation: unused,
  };
});

vi.mock("@/server/modules/chat", () => {
  const reach = (name: string) => async () => (
    fakes.reached.push(name),
    new Response(null, { status: 204 })
  );
  return {
    CHAT_ALLOWED_ROLES: ["member", "ebmb", "admin"],
    conversationController: {
      list: reach("list"),
      open: reach("open"),
      rename: reach("rename"),
      remove: reach("remove"),
    },
  };
});

const list = await import("./route");
const one = await import("./[id]/route");

const ID = "5f0c2d7e-8b1a-4c3d-9e2f-0a1b2c3d4e5f";
const at = (path: string, method = "GET") =>
  new Request(`http://localhost/api/conversations${path}`, { method });

const routes = [
  ["GET /api/conversations", "list", () => list.GET(at(""))],
  ["GET /api/conversations/:id", "open", () => one.GET(at(`/${ID}`))],
  ["PATCH /api/conversations/:id", "rename", () => one.PATCH(at(`/${ID}`, "PATCH"))],
  ["DELETE /api/conversations/:id", "remove", () => one.DELETE(at(`/${ID}`, "DELETE"))],
] as const;

beforeEach(() => {
  fakes.session = null;
  fakes.reached = [];
});

describe("conversation routes permissions", () => {
  it.each(routes)("%s refuses a signed-out caller with 401", async (_route, _action, call) => {
    const response = await call();
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ error: "unauthenticated" });
    expect(response.headers.get("x-request-id")).toBeTruthy();
    expect(fakes.reached).toEqual([]);
  });

  it.each(routes)(
    "%s lets a signed-in member reach the real controller",
    async (_route, action, call) => {
      fakes.session = { userId: "u1", role: "member", accessToken: "tok" };
      const response = await call();
      expect(response.status).toBe(204);
      expect(fakes.reached).toEqual([action]);
    },
  );
});
