import { describe, expect, it } from "vitest";
import type { Session } from "@/server/modules/auth";
import { type AuthedContext, createWithAuth } from "./withAuth";
import { withConsent } from "./withConsent";
import { withErrorHandler } from "./withErrorHandler";
import { withRole } from "./withRole";

// AC2 (#108): a route wrapped in withConsent refuses anyone who has not accepted the privacy notice.
const request = new Request("http://localhost/api/chat", { method: "POST" });

const sessionOf = (consentAt?: string | null): Session => ({
  userId: "u1",
  role: "member",
  accessToken: "tok",
  ...(consentAt === undefined ? {} : { consentAt }),
});

// The stack the chat route will use, with a fake auth service; the handler records whether it ran.
function route(session: Session | null) {
  const seen: AuthedContext[] = [];
  const withAuth = createWithAuth({ getSession: async () => session });
  const handler = async (_request: Request, context: AuthedContext) => {
    seen.push(context);
    return Response.json({ ok: true });
  };
  return {
    call: withErrorHandler(withAuth(withRole(["member"], withConsent(handler)))),
    seen,
  };
}

describe("withConsent", () => {
  it.each([
    ["has not accepted yet", sessionOf(null)],
    ["has no consent time on the session at all (fails closed)", sessionOf()],
  ])(
    "answers 403 consent_required when the person %s, and never runs the route",
    async (_why, session) => {
      const { call, seen } = route(session);
      const response = await call(request);
      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toMatchObject({ error: "consent_required" });
      expect(response.headers.get("x-request-id")).toBeTruthy();
      expect(seen).toEqual([]);
    },
  );

  it("runs the route, with the same session, once the person has accepted", async () => {
    const session = sessionOf("2026-12-09T06:50:35.123+00:00");
    const { call, seen } = route(session);
    const response = await call(request);
    expect(response.status).toBe(200);
    expect(seen.map((context) => context.session)).toEqual([session]);
  });

  it("leaves a guest to withAuth: 401, not 403", async () => {
    const { call } = route(null);
    expect((await call(request)).status).toBe(401);
  });
});
