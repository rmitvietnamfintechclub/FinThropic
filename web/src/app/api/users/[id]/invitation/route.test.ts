import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/server/modules/auth";

// Permission test for POST /api/users/:id/invitation (#236), through the real route file and its
// real wrappers. Only the two doors behind the wrappers are faked: who is signed in (auth) and the
// controller that would send the email (accounts), so a test can see whether an email would go.
const fakes = vi.hoisted(() => ({
  session: null as Session | null,
  sent: [] as Request[],
}));

vi.mock("@/server/modules/auth", () => ({
  authService: { getSession: async () => fakes.session },
}));

vi.mock("@/server/modules/accounts", () => ({
  usersController: {
    resendInvitation: async (request: Request) => {
      fakes.sent.push(request);
      return new Response(null, { status: 204 });
    },
  },
}));

const { POST } = await import("./route");

const sessionOf = (role: Session["role"]): Session => ({ userId: "u1", role, accessToken: "tok" });

const resend = () =>
  new Request("http://localhost/api/users/0b7c1a52-9a3e-4f43-8d0e-6f1d2c3b4a51/invitation", {
    method: "POST",
  });

beforeEach(() => {
  fakes.session = null;
  fakes.sent = [];
});

describe("POST /api/users/:id/invitation permissions", () => {
  it.each([
    ["anonymous", 401, "unauthenticated", null],
    ["a member", 403, "forbidden", sessionOf("member")],
    ["an EBMB", 403, "forbidden", sessionOf("ebmb")],
  ] as const)("refuses %s with %i %s and sends nothing", async (_who, status, error, session) => {
    fakes.session = session;
    const response = await POST(resend());
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toMatchObject({ error });
    expect(response.headers.get("x-request-id")).toBeTruthy();
    expect(fakes.sent).toEqual([]);
  });

  it("lets an Admin resend the invitation", async () => {
    fakes.session = sessionOf("admin");
    const response = await POST(resend());
    expect(response.status).toBe(204);
    expect(fakes.sent).toHaveLength(1);
  });
});
