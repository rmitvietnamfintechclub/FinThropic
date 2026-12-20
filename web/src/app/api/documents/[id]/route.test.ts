import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/server/modules/auth";

// Permission test for DELETE /api/documents/:id (#132), through the real route file and its real
// wrappers. Only the doors behind them are faked: who is signed in, and the controller that would
// delete, so a test can see whether anything was deleted.
const fakes = vi.hoisted(() => ({ session: null as Session | null, deleted: [] as string[] }));

vi.mock("@/server/modules/auth", () => ({
  authService: { getSession: async () => fakes.session },
}));
vi.mock("@/server/mock/config", () => ({ mockEnabled: () => false }));
vi.mock("@/server/modules/documents", () => ({
  documentRemovalController: {
    remove: async (request: Request) => {
      fakes.deleted.push(new URL(request.url).pathname);
      return new Response(null, { status: 204 });
    },
  },
}));

const { DELETE } = await import("./route");

const DOC = "11111111-1111-4111-8111-111111111111";
const sessionOf = (role: Session["role"]): Session => ({ userId: "u1", role, accessToken: "tok" });
const del = () => new Request(`http://localhost/api/documents/${DOC}`, { method: "DELETE" });

beforeEach(() => {
  fakes.session = null;
  fakes.deleted = [];
});

describe("DELETE /api/documents/:id permissions", () => {
  it.each([
    ["anonymous", 401, "unauthenticated", null],
    ["a member", 403, "forbidden", sessionOf("member")],
    ["an EBMB", 403, "forbidden", sessionOf("ebmb")],
  ] as const)("refuses %s with %i %s and deletes nothing", async (_who, status, error, session) => {
    fakes.session = session;
    const response = await DELETE(del());
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toMatchObject({ error });
    expect(fakes.deleted).toEqual([]);
  });

  it("lets an Admin delete", async () => {
    fakes.session = sessionOf("admin");
    const response = await DELETE(del());
    expect(response.status).toBe(204);
    expect(fakes.deleted).toEqual([`/api/documents/${DOC}`]);
  });
});
