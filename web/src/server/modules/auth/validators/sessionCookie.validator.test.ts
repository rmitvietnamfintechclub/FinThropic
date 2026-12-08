// @vitest-environment node
// Server code: the default browser-like environment drops a Cookie header, as a browser does.
import { createServerClient, stringToBase64URL } from "@supabase/ssr";
import { describe, expect, it } from "vitest";
import { SESSION_COOKIE } from "../constants/auth.constants";
import { hasSessionCookie, readSessionCookie } from "./sessionCookie.validator";

function withCookie(cookie: string | undefined) {
  return new Request("http://localhost/api/x", { headers: cookie ? { cookie } : {} });
}

function encoded(session: unknown) {
  return `base64-${stringToBase64URL(JSON.stringify(session))}`;
}

// A token that looks like a real one to supabase-js: three base64url parts, expiring in an hour.
function fakeJwt(userId: string) {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: userId, exp })}.${part("signature")}`;
}

/**
 * Lets @supabase/ssr itself write a session, the way sign-in will, and returns the Cookie header a
 * browser would send back. Supabase is never called: its fetch is a fake that knows one user.
 */
async function cookieWrittenBySupabase(accessToken: string, metadataSize = 0) {
  const user = {
    id: "u1",
    aud: "authenticated",
    email: "a@b.c",
    // Makes the stored session long enough that @supabase/ssr splits it into chunks.
    user_metadata: { padding: "x".repeat(metadataSize) },
    app_metadata: {},
    created_at: new Date().toISOString(),
  };
  const written = new Map<string, string>();
  const supabase = createServerClient("http://127.0.0.1:54321", "anon-key", {
    cookieOptions: { name: SESSION_COOKIE },
    cookies: {
      getAll: () => [],
      setAll: (cookies) => cookies.forEach(({ name, value }) => written.set(name, value)),
    },
    global: { fetch: async () => Response.json(user) },
  });
  const { error } = await supabase.auth.setSession({
    access_token: accessToken,
    refresh_token: "refresh-token",
  });
  if (error) throw error;
  // setAll runs once the auth event is handled; give it a turn of the event loop.
  await new Promise((resolve) => setTimeout(resolve, 0));
  return [...written].map(([name, value]) => `${name}=${value}`).join("; ");
}

describe("readSessionCookie", () => {
  it("reads the access token from a cookie @supabase/ssr wrote", async () => {
    const token = fakeJwt("u1");
    const cookie = await cookieWrittenBySupabase(token);
    expect(cookie).toContain(`${SESSION_COOKIE}=`);
    await expect(readSessionCookie(withCookie(cookie))).resolves.toBe(token);
  });

  it("joins a session that @supabase/ssr split into chunks", async () => {
    const token = fakeJwt("u1");
    const cookie = await cookieWrittenBySupabase(token, 8000);
    expect(cookie).toContain(`${SESSION_COOKIE}.0=`);
    expect(cookie).toContain(`${SESSION_COOKIE}.1=`);
    await expect(readSessionCookie(withCookie(cookie))).resolves.toBe(token);
  });

  it("finds the session among other cookies", async () => {
    const cookie = `theme=dark; ${SESSION_COOKIE}=${encoded({ access_token: "tok" })}; x=1`;
    await expect(readSessionCookie(withCookie(cookie))).resolves.toBe("tok");
  });

  it("also reads a session stored as plain JSON (cookieEncoding 'raw')", async () => {
    const cookie = `${SESSION_COOKIE}=${encodeURIComponent(JSON.stringify({ access_token: "tok" }))}`;
    await expect(readSessionCookie(withCookie(cookie))).resolves.toBe("tok");
  });

  it.each([
    ["no cookie header", undefined],
    ["other cookies only", "theme=dark"],
    ["a cookie with a similar name", `${SESSION_COOKIE}-old=${encoded({ access_token: "tok" })}`],
    ["an empty value", `${SESSION_COOKIE}=`],
    ["broken base64", `${SESSION_COOKIE}=base64-%%%`],
    ["text that is not JSON", `${SESSION_COOKIE}=${encoded("x").slice(0, -3)}`],
    ["JSON without an access token", `${SESSION_COOKIE}=${encoded({ refresh_token: "r" })}`],
    ["an access token that is not text", `${SESSION_COOKIE}=${encoded({ access_token: 42 })}`],
    ["an empty access token", `${SESSION_COOKIE}=${encoded({ access_token: "" })}`],
  ])("is null for %s", async (_case, cookie) => {
    await expect(readSessionCookie(withCookie(cookie))).resolves.toBeNull();
  });
});

describe("hasSessionCookie", () => {
  it.each([
    ["the whole session", [{ name: SESSION_COOKIE, value: "base64-x" }]],
    ["a chunked session", [{ name: `${SESSION_COOKIE}.0`, value: "base64-x" }]],
    [
      "a session among other cookies",
      [
        { name: "theme", value: "dark" },
        { name: `${SESSION_COOKIE}.1`, value: "rest" },
      ],
    ],
  ])("is true for %s", (_, cookies) => {
    expect(hasSessionCookie(cookies)).toBe(true);
  });

  it.each([
    ["no cookies", []],
    ["other cookies only", [{ name: "theme", value: "dark" }]],
    ["an empty session cookie", [{ name: SESSION_COOKIE, value: "" }]],
    ["a name that only starts the same", [{ name: `${SESSION_COOKIE}-old`, value: "x" }]],
    ["a chunk suffix that is not a number", [{ name: `${SESSION_COOKIE}.a`, value: "x" }]],
  ])("is false for %s", (_, cookies) => {
    expect(hasSessionCookie(cookies)).toBe(false);
  });
});
