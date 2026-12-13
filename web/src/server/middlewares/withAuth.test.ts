import { describe, expect, it } from "vitest";
import type { Role, Session } from "@/server/modules/auth";
import { type AuthedContext, createWithAuth } from "./withAuth";
import { withErrorHandler } from "./withErrorHandler";
import { withRole } from "./withRole";

const request = new Request("http://localhost/api/users", { method: "POST" });

function sessionOf(role: Role): Session {
  return { userId: "u1", role, accessToken: "tok" };
}

// The handler records the context it was given, so a test can see whether it ran and with what.
function recordingHandler() {
  const seen: AuthedContext[] = [];
  const handler = async (_request: Request, context: AuthedContext) => {
    seen.push(context);
    return Response.json({ ok: true });
  };
  return { handler, seen };
}

// The full stack a route uses, with a fake auth service that answers with the given session.
function adminRoute(session: Session | null) {
  const withAuth = createWithAuth({ getSession: async () => session });
  const { handler, seen } = recordingHandler();
  return { route: withErrorHandler(withAuth(withRole(["admin"], handler))), seen };
}

describe("withAuth", () => {
  it("answers 401 unauthenticated with the request id when there is no session", async () => {
    const withAuth = createWithAuth({ getSession: async () => null });
    const { handler, seen } = recordingHandler();
    const response = await withAuth(handler)(request, { requestId: "r1" });
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "unauthenticated", requestId: "r1" });
    expect(seen).toEqual([]);
  });

  it("passes the session to the handler", async () => {
    const withAuth = createWithAuth({ getSession: async () => sessionOf("member") });
    const { handler, seen } = recordingHandler();
    const response = await withAuth(handler)(request, { requestId: "r1" });
    expect(response.status).toBe(200);
    expect(seen).toEqual([{ requestId: "r1", session: sessionOf("member") }]);
  });
});

describe("withRole", () => {
  it("answers 403 forbidden when the role is not in the list, and never runs the handler", async () => {
    const { handler, seen } = recordingHandler();
    const response = await withRole(["admin"], handler)(request, {
      requestId: "r1",
      session: sessionOf("member"),
    });
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: "forbidden", requestId: "r1" });
    expect(seen).toEqual([]);
  });

  it("runs the handler when the role is in the list", async () => {
    const { handler, seen } = recordingHandler();
    const response = await withRole(["ebmb", "admin"], handler)(request, {
      requestId: "r1",
      session: sessionOf("ebmb"),
    });
    expect(response.status).toBe(200);
    expect(seen).toHaveLength(1);
  });
});

// Permission test for an Admin-only route, through the same wrappers POST /api/users will use.
describe("withErrorHandler(withAuth(withRole(['admin'], handler)))", () => {
  it.each([
    ["anonymous", 401, null],
    ["member", 403, sessionOf("member")],
    ["ebmb", 403, sessionOf("ebmb")],
  ] as const)("refuses %s with %i and never runs the handler", async (_who, status, session) => {
    const { route, seen } = adminRoute(session);
    const response = await route(request);
    expect(response.status).toBe(status);
    expect(response.headers.get("x-request-id")).toBeTruthy();
    expect(seen).toEqual([]);
  });

  it("lets an admin through", async () => {
    const { route, seen } = adminRoute(sessionOf("admin"));
    expect((await route(request)).status).toBe(200);
    expect(seen[0]?.session.role).toBe("admin");
  });
});
