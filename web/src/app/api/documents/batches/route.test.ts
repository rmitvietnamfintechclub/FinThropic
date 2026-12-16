import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/server/modules/auth";

// Permission test for POST /api/documents/batches (PBI-021 AC4, TC4), through the real route file and
// its real wrappers. Only the doors behind the wrappers are faked: who is signed in (auth) and the
// controller that would create the batch (documents), so a test can see whether anything was written.
const fakes = vi.hoisted(() => ({
  session: null as Session | null,
  created: [] as Request[],
}));

vi.mock("@/server/modules/auth", () => ({
  authService: { getSession: async () => fakes.session },
}));

vi.mock("@/server/mock/config", () => ({ mockEnabled: () => false }));

vi.mock("@/server/modules/documents", () => ({
  uploadController: {
    createBatch: async (request: Request) => {
      fakes.created.push(request);
      return Response.json({ batchId: "b1", files: [] }, { status: 201 });
    },
  },
}));

const { POST } = await import("./route");

const sessionOf = (role: Session["role"]): Session => ({ userId: "u1", role, accessToken: "tok" });

function post() {
  return new Request("http://localhost/api/documents/batches", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      accessLevel: "member",
      academicYear: "2026",
      files: [{ name: "a.pdf", size: 10 }],
    }),
  });
}

beforeEach(() => {
  fakes.session = null;
  fakes.created = [];
});

describe("POST /api/documents/batches permissions", () => {
  it.each([
    ["anonymous", 401, "unauthenticated", null],
    ["a member", 403, "forbidden", sessionOf("member")],
    ["an EBMB", 403, "forbidden", sessionOf("ebmb")],
  ] as const)(
    "refuses %s with %i %s and creates no batch",
    async (_who, status, error, session) => {
      fakes.session = session;
      const response = await POST(post());
      expect(response.status).toBe(status);
      await expect(response.json()).resolves.toMatchObject({ error });
      expect(response.headers.get("x-request-id")).toBeTruthy();
      expect(fakes.created).toEqual([]);
    },
  );

  it("lets an Admin create a batch", async () => {
    fakes.session = sessionOf("admin");
    const response = await POST(post());
    expect(response.status).toBe(201);
    expect(fakes.created).toHaveLength(1);
  });
});
