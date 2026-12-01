// @vitest-environment node
// Server code: the default browser-like environment hides Set-Cookie headers, as a browser does.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { mockRedirect } from "./guard";
import { mockConsent, mockReset, mockSignIn, mockSignOut } from "./handlers";

// Made-up accounts: the real test accounts live only in a developer's .env.local.
const env = vi.hoisted(() => ({
  MOCK_AUTH_ENABLED: true,
  NODE_ENV: "development",
  SUPABASE_SECRET_KEY: "test-secret",
  MOCK_AUTH_ACCOUNTS: JSON.stringify([
    { email: "member@example.com", password: "member-test-pass", role: "member" },
    { email: "admin@example.com", password: "admin-test-pass", role: "admin" },
  ]),
}));
vi.mock("@/server/config/env", () => ({ getEnv: () => env }));

function post(handler: typeof mockSignIn, body?: unknown, cookie = "") {
  return withErrorHandler(handler)(
    new Request("http://localhost/api/test", {
      method: "POST",
      headers: { cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}
/** The name=value part of a response's cookies, as a browser would send them back. */
const cookiesOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
const signInAs = async (who: "member" | "admin") =>
  cookiesOf(await post(mockSignIn, { email: `${who}@example.com`, password: `${who}-test-pass` }))
    .split("; ")
    .filter((pair) => pair.startsWith("mock_session="))
    .join("; ");

beforeEach(() => {
  env.MOCK_AUTH_ENABLED = true;
  env.NODE_ENV = "development";
});

describe("mock sign-in", () => {
  it("answers with the role and an HTTP-only session cookie", async () => {
    const response = await post(mockSignIn, {
      email: "Admin@Example.com",
      password: "admin-test-pass",
    });
    await expect(response.json()).resolves.toEqual({ role: "admin" });
    expect(response.headers.get("set-cookie")).toMatch(/^mock_session=.+HttpOnly/);
  });

  it("refuses a wrong password and an unknown email the same way", async () => {
    for (const email of ["member@example.com", "nobody@example.com"]) {
      const response = await post(mockSignIn, { email, password: "wrong" });
      expect(response.status).toBe(401);
      expect(response.headers.get("set-cookie")).toBeNull();
    }
  });

  it("answers 400 to a body that does not match the contract", async () => {
    expect((await post(mockSignIn, { email: "x" })).status).toBe(400);
  });

  it.each([
    ["switched off", false, "development"],
    ["in a production build", true, "production"],
  ])("does not exist when %s", async (_label, enabled, mode) => {
    env.MOCK_AUTH_ENABLED = enabled;
    env.NODE_ENV = mode;
    for (const handler of [mockSignIn, mockSignOut, mockConsent, mockReset]) {
      expect((await post(handler, {})).status).toBe(404);
    }
    expect(mockRedirect("/chat", null)).toBeNull();
  });
});

describe("mock flow", () => {
  it("sends a signed-out visitor to sign-in", () => {
    expect(mockRedirect("/chat", null)).toBe("/sign-in");
    expect(mockRedirect("/consent", "mock_session=forged.value")).toBe("/sign-in");
  });

  it("forgets the acceptance at every sign-in, so the notice shows again", async () => {
    const response = await post(mockSignIn, {
      email: "member@example.com",
      password: "member-test-pass",
    });
    expect(response.headers.getSetCookie()).toContainEqual(
      expect.stringMatching(/^mock_consent=;.*Max-Age=0/),
    );
  });

  it("shows the notice until it is accepted, then lets the person through", async () => {
    const session = await signInAs("member");
    expect(mockRedirect("/chat", session)).toBe("/consent");
    expect(mockRedirect("/consent", session)).toBeNull();

    const accepted = await post(mockConsent, undefined, session);
    await expect(accepted.json()).resolves.toMatchObject({ role: "member" });
    const consent = cookiesOf(accepted);

    expect(mockRedirect("/chat", `${session}; ${consent}`)).toBeNull();
    expect(mockRedirect("/consent", `${session}; ${consent}`)).toBe("/chat");
    // Another account has not accepted anything.
    expect(mockRedirect("/admin", `${await signInAs("admin")}; ${consent}`)).toBe("/consent");
  });

  it("keeps a member out of the admin area", async () => {
    const session = await signInAs("member");
    const consent = cookiesOf(await post(mockConsent, undefined, session));
    expect(mockRedirect("/admin", `${session}; ${consent}`)).toBe("/chat");
  });

  it("refuses consent without a session", async () => {
    expect((await post(mockConsent)).status).toBe(401);
  });

  it("clears the session on sign-out and everything on reset", async () => {
    expect((await post(mockSignOut)).headers.get("set-cookie")).toContain("Max-Age=0");
    const reset = await post(mockReset);
    expect(reset.headers.get("location")).toBe("/sign-in");
    expect(reset.headers.getSetCookie()).toHaveLength(2);
  });
});
