// @vitest-environment node
// Server code: the default browser-like environment hides Set-Cookie and drops Cookie headers.
import { describe, expect, it } from "vitest";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import type { CookieToSet, SignInResult, SignInService } from "../interfaces/auth.interface";
import { createAuthController } from "./auth.controller";

const SESSION: CookieToSet = {
  name: "finthropic-session",
  value: "base64-session",
  options: { path: "/", httpOnly: true, sameSite: "lax", secure: true, maxAge: 34560000 },
};
const REMOVED: CookieToSet = { ...SESSION, value: "", options: { ...SESSION.options, maxAge: 0 } };
const CACHE = { "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0" };

/** A fake service: Supabase "writes" the given cookies, then the service answers with `result`. */
function controllerWith(result: SignInResult, written: CookieToSet[][] = []) {
  const seen: { email: string; password: string }[] = [];
  const service: SignInService = {
    signIn: async (cookies, credentials) => {
      seen.push(credentials);
      for (const batch of written) cookies.setAll(batch, CACHE);
      return result;
    },
    signOut: async (cookies) => {
      for (const batch of written) cookies.setAll(batch, CACHE);
    },
  };
  const controller = createAuthController(service);
  return {
    signIn: withErrorHandler(controller.signIn),
    signOut: withErrorHandler(controller.signOut),
    seen,
  };
}

function post(path: string, body?: unknown, raw?: string) {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-request-id": "r1" },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
}

const credentials = { email: " a@example.com ", password: " spaces count " };

describe("POST /api/auth/sign-in controller", () => {
  it("answers 200 with the role only, and the session as a cookie", async () => {
    const { signIn, seen } = controllerWith({ kind: "signed_in", role: "admin" }, [[SESSION]]);
    const response = await signIn(post("/api/auth/sign-in", credentials));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ role: "admin" });
    const setCookie = response.headers.getSetCookie();
    expect(setCookie).toHaveLength(1);
    expect(setCookie[0]).toMatch(/^finthropic-session=base64-session;/);
    expect(setCookie[0]).toMatch(/HttpOnly/i);
    expect(response.headers.get("cache-control")).toContain("no-store");
    // The email is trimmed by the contract; the password is passed exactly as typed.
    expect(seen).toEqual([{ email: "a@example.com", password: " spaces count " }]);
  });

  it("answers 401 unauthenticated for a refusal, with nothing that says why", async () => {
    const { signIn } = controllerWith({ kind: "refused" });
    const response = await signIn(post("/api/auth/sign-in", credentials));
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "unauthenticated", requestId: "r1" });
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it("answers 403 forbidden for a deactivated account, and only the cookie's removal", async () => {
    // Supabase wrote the session, then the service ended it: the last write wins.
    const { signIn } = controllerWith({ kind: "deactivated" }, [[SESSION], [REMOVED]]);
    const response = await signIn(post("/api/auth/sign-in", credentials));
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: "forbidden", requestId: "r1" });
    const setCookie = response.headers.getSetCookie();
    expect(setCookie).toHaveLength(1);
    expect(setCookie[0]).toMatch(/^finthropic-session=;/);
    expect(setCookie[0]).toMatch(/Max-Age=0/i);
  });

  it.each([
    ["no body", undefined, undefined],
    ["a body that is not JSON", undefined, "email=a@example.com"],
    ["a bad email", { email: "not-an-email", password: "x" }, undefined],
    ["no password", { email: "a@example.com" }, undefined],
    ["an empty password", { email: "a@example.com", password: "" }, undefined],
    [
      "a password over 200 characters",
      { email: "a@example.com", password: "x".repeat(201) },
      undefined,
    ],
  ])("answers 400 invalid_request for %s, without asking the service", async (_case, body, raw) => {
    const { signIn, seen } = controllerWith({ kind: "signed_in", role: "member" });
    const response = await signIn(post("/api/auth/sign-in", body, raw));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "invalid_request", requestId: "r1" });
    expect(seen).toEqual([]);
  });
});

describe("POST /api/auth/sign-out controller", () => {
  it("answers 204 and removes the cookie", async () => {
    const { signOut } = controllerWith({ kind: "refused" }, [[REMOVED]]);
    const response = await signOut(post("/api/auth/sign-out"));
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(response.headers.getSetCookie()[0]).toMatch(/Max-Age=0/i);
  });

  it("answers 204 when there was no session to end", async () => {
    const { signOut } = controllerWith({ kind: "refused" });
    const response = await signOut(post("/api/auth/sign-out"));
    expect(response.status).toBe(204);
    expect(response.headers.getSetCookie()).toEqual([]);
  });
});
