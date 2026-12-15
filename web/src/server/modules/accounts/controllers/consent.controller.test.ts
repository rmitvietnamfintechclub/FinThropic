import { describe, expect, it } from "vitest";
import type { AuthedContext } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import type { Session } from "@/server/modules/auth";
import { createConsentController } from "./consent.controller";

// A fake service that records whose consent it was asked to save and answers with a stored time.
function controller(answer: string) {
  const users: string[] = [];
  const accept = createConsentController({
    recordConsent: async (userId) => {
      users.push(userId);
      return answer;
    },
  }).accept;
  return { accept, users };
}

const sessionOf = (role: Session["role"]): Session => ({
  userId: "u1",
  role,
  accessToken: "tok",
  consentAt: null,
});

const call = (accept: ReturnType<typeof controller>["accept"], session: Session) =>
  withErrorHandler((request, context) => accept(request, { ...context, session } as AuthedContext))(
    new Request("http://localhost/api/consent", { method: "POST" }),
  );

describe("consent controller", () => {
  it("saves the signed-in person's consent and answers the contract's shape, not cached", async () => {
    const { accept, users } = controller("2026-12-09 06:50:35.123+00");
    const response = await call(accept, sessionOf("member"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      consentAt: "2026-12-09T06:50:35.123Z",
      role: "member",
    });
    expect(users).toEqual(["u1"]);
  });

  it("sends the role, so the notice knows where to go next", async () => {
    const { accept } = controller("2026-12-09T06:50:35.123Z");
    await expect((await call(accept, sessionOf("admin"))).json()).resolves.toMatchObject({
      role: "admin",
    });
  });

  it("answers 500, not 400, when its own answer breaks the contract", async () => {
    // A role the contract does not know: our data is wrong, not the caller's request.
    const { accept } = controller("2026-12-09T06:50:35.123Z");
    const response = await call(accept, sessionOf("owner" as Session["role"]));
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toMatchObject({ error: "internal_error" });
  });
});
