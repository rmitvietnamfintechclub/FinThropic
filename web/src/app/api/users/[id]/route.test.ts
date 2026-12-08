import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/server/modules/auth";

// Permission test for PATCH /api/users/:id (AC3, #106), through the real route file and its real
// wrappers. Only the two doors behind the wrappers are faked: who is signed in (auth) and the
// controller that would deactivate (accounts), so a test can see whether anything would have changed.
const fakes = vi.hoisted(() => ({
  session: null as Session | null,
  deactivated: [] as Request[],
}));

vi.mock("@/server/modules/auth", () => ({
  authService: { getSession: async () => fakes.session },
}));

vi.mock("@/server/modules/accounts", () => ({
  usersController: {
    deactivate: async (request: Request) => {
      fakes.deactivated.push(request);
      return Response.json({ status: "deactivated" });
    },
  },
}));

const { PATCH } = await import("./route");

const sessionOf = (role: Session["role"]): Session => ({ userId: "u1", role, accessToken: "tok" });

function patch() {
  return new Request("http://localhost/api/users/0b7c1a52-9a3e-4f43-8d0e-6f1d2c3b4a51", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ status: "deactivated" }),
  });
}

beforeEach(() => {
  fakes.session = null;
  fakes.deactivated = [];
});

describe("PATCH /api/users/:id permissions", () => {
  it.each([
    ["anonymous", 401, "unauthenticated", null],
    ["a member", 403, "forbidden", sessionOf("member")],
    ["an EBMB", 403, "forbidden", sessionOf("ebmb")],
  ] as const)(
    "refuses %s with %i %s and deactivates nobody",
    async (_who, status, error, session) => {
      fakes.session = session;
      const response = await PATCH(patch());
      expect(response.status).toBe(status);
      await expect(response.json()).resolves.toMatchObject({ error });
      expect(response.headers.get("x-request-id")).toBeTruthy();
      expect(fakes.deactivated).toEqual([]);
    },
  );

  it("lets an Admin deactivate an account", async () => {
    fakes.session = sessionOf("admin");
    const response = await PATCH(patch());
    expect(response.status).toBe(200);
    expect(fakes.deactivated).toHaveLength(1);
  });
});
