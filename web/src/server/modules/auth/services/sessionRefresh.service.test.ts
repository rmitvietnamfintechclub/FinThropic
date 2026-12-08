import { afterEach, describe, expect, it, vi } from "vitest";
import { SESSION_COOKIE } from "../constants/auth.constants";
import type {
  CookieToSet,
  SessionCookieRepository,
  SessionCookies,
} from "../interfaces/auth.interface";
import { DefaultSessionRefresher } from "./sessionRefresh.service";

const NEW_COOKIE: CookieToSet = { name: SESSION_COOKIE, value: "new", options: { path: "/" } };

function jar(names: string[], value = "secret-token-value") {
  const written: CookieToSet[][] = [];
  const cookies: SessionCookies = {
    getAll: () => names.map((name) => ({ name, value })),
    setAll: (changed) => written.push(changed),
  };
  return { cookies, written };
}

/** A repository that writes NEW_COOKIE after `delayMs`, or fails with `error`. */
function repository(options: { delayMs?: number; error?: Error } = {}) {
  const calls = { count: 0 };
  const repo: Pick<SessionCookieRepository, "refresh"> = {
    async refresh(cookies) {
      calls.count += 1;
      if (options.delayMs) await new Promise((resolve) => setTimeout(resolve, options.delayMs));
      if (options.error) throw options.error;
      cookies.setAll([NEW_COOKIE], {});
    },
  };
  return { repo, calls };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("DefaultSessionRefresher.refresh", () => {
  it("does nothing without a session cookie, and never calls Supabase", async () => {
    const { repo, calls } = repository();
    const { cookies, written } = jar(["theme", `${SESSION_COOKIE}-old`]);
    await new DefaultSessionRefresher(repo).refresh(cookies);
    expect(calls.count).toBe(0);
    expect(written).toEqual([]);
  });

  it("does nothing for an empty session cookie", async () => {
    const { repo, calls } = repository();
    await new DefaultSessionRefresher(repo).refresh(jar([SESSION_COOKIE], "").cookies);
    expect(calls.count).toBe(0);
  });

  it.each([[SESSION_COOKIE], [`${SESSION_COOKIE}.0`]])(
    "refreshes when %s is sent, and passes on what is written",
    async (name) => {
      const { repo, calls } = repository();
      const { cookies, written } = jar([name]);
      await new DefaultSessionRefresher(repo).refresh(cookies);
      expect(calls.count).toBe(1);
      expect(written).toEqual([[NEW_COOKIE]]);
    },
  );

  it("never throws when the refresh fails, and logs no token", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { repo } = repository({ error: new Error("session refresh failed: Auth is down") });
    const { cookies, written } = jar([SESSION_COOKIE]);
    await expect(new DefaultSessionRefresher(repo).refresh(cookies)).resolves.toBeUndefined();
    expect(written).toEqual([]);
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]?.[0])).toContain("session refresh failed");
    expect(String(warn.mock.calls[0]?.[0])).not.toContain("secret-token-value");
  });

  it("stops waiting at the time limit and drops cookies that arrive later", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { repo } = repository({ delayMs: 10_000 });
    const { cookies, written } = jar([SESSION_COOKIE]);
    let done = false;
    const refreshing = new DefaultSessionRefresher(repo, 3000).refresh(cookies).then(() => {
      done = true;
    });

    await vi.advanceTimersByTimeAsync(2999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await refreshing;
    expect(done).toBe(true);
    expect(String(warn.mock.calls[0]?.[0])).toContain("session refresh timed out");

    // The slow refresh finishes later, after the response has gone: nothing is written.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(written).toEqual([]);
  });

  it("writes the cookies of a refresh that finishes in time", async () => {
    vi.useFakeTimers();
    const { repo } = repository({ delayMs: 100 });
    const { cookies, written } = jar([SESSION_COOKIE]);
    const refreshing = new DefaultSessionRefresher(repo, 3000).refresh(cookies);
    await vi.advanceTimersByTimeAsync(100);
    await refreshing;
    expect(written).toEqual([[NEW_COOKIE]]);
  });
});
