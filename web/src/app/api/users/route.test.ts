import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/server/modules/auth";

// Permission tests for POST /api/users (AC2) and GET /api/users (#246), through the real route file
// and its real wrappers. Only the two doors behind the wrappers are faked: who is signed in (auth)
// and the controllers (accounts), so a test can see whether an account would have been made or listed.
const fakes = vi.hoisted(() => ({
  session: null as Session | null,
  created: [] as Request[],
  listed: [] as Request[],
}));

vi.mock("@/server/modules/auth", () => ({
  authService: { getSession: async () => fakes.session },
}));

vi.mock("@/server/modules/accounts", () => ({
  usersController: {
    create: async (request: Request) => {
      fakes.created.push(request);
      return Response.json({ id: "u2" }, { status: 201 });
    },
  },
  userListController: {
    list: async (request: Request) => {
      fakes.listed.push(request);
      return Response.json({ items: [], page: 1, pageSize: 20, total: 0 });
    },
  },
}));

const { GET, POST } = await import("./route");

const sessionOf = (role: Session["role"]): Session => ({ userId: "u1", role, accessToken: "tok" });

function post() {
  return new Request("http://localhost/api/users", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "An",
      email: "s3999001@rmit.edu.vn",
      role: "admin",
      semester: "2026C",
    }),
  });
}

beforeEach(() => {
  fakes.session = null;
  fakes.created = [];
  fakes.listed = [];
});

describe("POST /api/users permissions", () => {
  it.each([
    ["anonymous", 401, "unauthenticated", null],
    ["a member", 403, "forbidden", sessionOf("member")],
    ["an EBMB", 403, "forbidden", sessionOf("ebmb")],
  ] as const)(
    "refuses %s with %i %s and makes no account",
    async (_who, status, error, session) => {
      fakes.session = session;
      const response = await POST(post());
      expect(response.status).toBe(status);
      await expect(response.json()).resolves.toMatchObject({ error });
      expect(response.headers.get("x-request-id")).toBeTruthy();
      expect(fakes.created).toEqual([]);
    },
  );

  it("lets an Admin create an account", async () => {
    fakes.session = sessionOf("admin");
    const response = await POST(post());
    expect(response.status).toBe(201);
    expect(fakes.created).toHaveLength(1);
  });
});

describe("GET /api/users permissions", () => {
  const list = () => GET(new Request("http://localhost/api/users?search=an"));

  it.each([
    ["anonymous", 401, "unauthenticated", null],
    ["a member", 403, "forbidden", sessionOf("member")],
    ["an EBMB", 403, "forbidden", sessionOf("ebmb")],
  ] as const)("refuses %s with %i %s and lists nobody", async (_who, status, error, session) => {
    fakes.session = session;
    const response = await list();
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toMatchObject({ error });
    expect(fakes.listed).toEqual([]);
  });

  it("lets an Admin list the accounts", async () => {
    fakes.session = sessionOf("admin");
    const response = await list();
    expect(response.status).toBe(200);
    expect(fakes.listed).toHaveLength(1);
  });
});
