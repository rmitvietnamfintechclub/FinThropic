// @vitest-environment node
// Server code: the default browser-like environment drops cookie headers, as a browser does.
import { createServerClient, stringToBase64URL } from "@supabase/ssr";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SESSION_COOKIE, sessionCookieOptions } from "../constants/auth.constants";
import type { CookieToSet, SessionCookies } from "../interfaces/auth.interface";
import { readSessionCookie } from "../validators/sessionCookie.validator";
import { SupabaseSessionCookieRepository } from "./sessionCookie.repository";

const nowSeconds = () => Math.floor(Date.now() / 1000);

function fakeJwt(userId: string, expiresAt: number) {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: userId, exp: expiresAt })}.${part("sig")}`;
}

const user = {
  id: "u1",
  aud: "authenticated",
  email: "a@b.c",
  app_metadata: {},
  user_metadata: {},
  created_at: "2026-12-01T00:00:00Z",
};

/** A session as @supabase/ssr stores it, with its access token expiring `expiresIn` seconds from now. */
function storedSession(expiresIn: number, label = "old") {
  const expiresAt = nowSeconds() + expiresIn;
  return {
    access_token: fakeJwt(`u1-${label}`, expiresAt),
    refresh_token: `refresh-${label}`,
    token_type: "bearer",
    expires_in: Math.max(expiresIn, 0),
    expires_at: expiresAt,
    user,
  };
}

function cookieValue(session: unknown) {
  return `base64-${stringToBase64URL(JSON.stringify(session))}`;
}

/** The cookies of one request, recording what the repository asks to change. */
function jar(session: unknown) {
  const changes: CookieToSet[] = [];
  const headers: Record<string, string> = {};
  const cookies: SessionCookies = {
    getAll: () => [{ name: SESSION_COOKIE, value: cookieValue(session) }],
    setAll: (written, cacheHeaders) => {
      changes.push(...written);
      Object.assign(headers, cacheHeaders);
    },
  };
  return { cookies, changes, headers };
}

/** The real @supabase/ssr client, with the app's cookie options and a fake Supabase behind fetch. */
function repositoryWith(fetch: (url: string, init?: RequestInit) => Promise<Response>) {
  const calls: string[] = [];
  const repository = new SupabaseSessionCookieRepository((cookies) =>
    createServerClient("http://127.0.0.1:54321", "anon-key", {
      cookies,
      cookieOptions: sessionCookieOptions(true),
      global: {
        fetch: async (input, init) => {
          calls.push(String(input));
          return fetch(String(input), init);
        },
      },
    }),
  );
  return { repository, calls };
}

/** What the browser would send next, built from the cookies the repository wrote. */
function nextRequest(changes: CookieToSet[]) {
  const cookie = changes
    .filter((change) => change.value)
    .map((change) => `${change.name}=${change.value}`)
    .join("; ");
  return new Request("http://localhost/api/x", { headers: { cookie } });
}

describe("SupabaseSessionCookieRepository.refresh", () => {
  afterEach(() => vi.useRealTimers());

  it("leaves a fresh session alone and never calls Supabase", async () => {
    const { repository, calls } = repositoryWith(async () => Response.json({}));
    const { cookies, changes } = jar(storedSession(3600));
    await repository.refresh(cookies);
    expect(calls).toEqual([]);
    expect(changes).toEqual([]);
  });

  it("refreshes an expired session and writes the new tokens with the app's cookie options", async () => {
    const fresh = storedSession(3600, "new");
    const { repository, calls } = repositoryWith(async () => Response.json(fresh));
    const { cookies, changes, headers } = jar(storedSession(-60));

    await repository.refresh(cookies);

    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("/auth/v1/token?grant_type=refresh_token");
    expect(changes.length).toBeGreaterThan(0);
    for (const change of changes.filter((written) => written.value)) {
      expect(change.options).toMatchObject({
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        path: "/",
      });
    }
    // The next request reads the new token, so the old one is never sent again.
    await expect(readSessionCookie(nextRequest(changes))).resolves.toBe(fresh.access_token);
    expect(headers["Cache-Control"]).toContain("no-store");
  });

  it("refreshes a session that expires within 90 seconds, before it fails mid-request", async () => {
    const fresh = storedSession(3600, "new");
    const { repository, calls } = repositoryWith(async () => Response.json(fresh));
    const { cookies } = jar(storedSession(30));
    await repository.refresh(cookies);
    expect(calls).toHaveLength(1);
  });

  it("clears the cookie when Auth refuses the refresh token, and does not throw", async () => {
    const { repository } = repositoryWith(async () =>
      Response.json(
        { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" },
        { status: 400 },
      ),
    );
    const { cookies, changes } = jar(storedSession(-60));

    await expect(repository.refresh(cookies)).resolves.toBeUndefined();

    expect(changes.length).toBeGreaterThan(0);
    for (const change of changes) {
      expect(change.value).toBe("");
      expect(change.options.maxAge).toBe(0);
    }
  });

  it("throws and keeps the cookie when Supabase cannot be reached, after its 30 s of retries", async () => {
    // supabase-js retries a network failure with backoff for up to 30 s. Fake timers run them at once.
    vi.useFakeTimers();
    const { repository, calls } = repositoryWith(async () => {
      throw new TypeError("fetch failed");
    });
    const { cookies, changes } = jar(storedSession(-60));
    const refreshed = expect(repository.refresh(cookies)).rejects.toThrow("session refresh failed");
    await vi.runAllTimersAsync();
    await refreshed;
    expect(calls.length).toBeGreaterThan(1);
    expect(changes).toEqual([]);
  });
});
