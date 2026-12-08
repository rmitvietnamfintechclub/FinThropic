import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/server/modules/auth";

// Permission test for GET /api/audit (AC3: a Member cannot read the log), through the real route
// file and its real wrappers. Only the two doors behind the wrappers are faked: who is signed in
// (auth) and the controller that would read the log (audit), so a test can see whether it was read.
const fakes = vi.hoisted(() => ({
  session: null as Session | null,
  reads: [] as Request[],
}));

vi.mock("@/server/modules/auth", () => ({
  authService: { getSession: async () => fakes.session },
}));

vi.mock("@/server/modules/audit", () => ({
  auditController: {
    list: async (request: Request) => {
      fakes.reads.push(request);
      return Response.json({ items: [], page: 1, pageSize: 20, total: 0 });
    },
  },
}));

const { GET } = await import("./route");

const sessionOf = (role: Session["role"]): Session => ({ userId: "u1", role, accessToken: "tok" });

const get = () => new Request("http://localhost/api/audit?role=admin");

beforeEach(() => {
  fakes.session = null;
  fakes.reads = [];
});

describe("GET /api/audit permissions", () => {
  it.each([
    ["anonymous", 401, "unauthenticated", null],
    ["a member", 403, "forbidden", sessionOf("member")],
    ["an EBMB", 403, "forbidden", sessionOf("ebmb")],
  ] as const)("refuses %s with %i %s and reads no log", async (_who, status, error, session) => {
    fakes.session = session;
    const response = await GET(get());
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toMatchObject({ error });
    expect(response.headers.get("x-request-id")).toBeTruthy();
    expect(fakes.reads).toEqual([]);
  });

  it("lets an Admin read the log", async () => {
    fakes.session = sessionOf("admin");
    const response = await GET(get());
    expect(response.status).toBe(200);
    expect(fakes.reads).toHaveLength(1);
  });
});
