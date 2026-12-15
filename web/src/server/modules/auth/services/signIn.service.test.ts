import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProfileRepository, StoredProfile } from "@/server/modules/accounts";
import type { SessionCookieRepository, SessionCookies } from "../interfaces/auth.interface";
import { DefaultSignInService } from "./signIn.service";

const credentials = { email: "a@b.c", password: "test-only-password" };
const cookies: SessionCookies = { getAll: () => [], setAll: () => {} };

interface Options {
  /** What Supabase Auth answers: who signed in, or null for a refusal. */
  signedIn?: { userId: string; accessToken: string } | null;
  /** The profile, or an Error to throw when it is read. */
  profile?: StoredProfile | null | Error;
  signOutError?: Error;
}

function setup(options: Options = {}) {
  const calls = { signOut: 0, profile: [] as { token: string; userId: string }[] };
  const sessions: SessionCookieRepository = {
    refresh: async () => {},
    signIn: async () =>
      options.signedIn === undefined ? { userId: "u1", accessToken: "tok" } : options.signedIn,
    signOut: async () => {
      calls.signOut += 1;
      if (options.signOutError) throw options.signOutError;
    },
  };
  const profiles: ProfileRepository = {
    findOwn: async (token, userId) => {
      calls.profile.push({ token, userId });
      if (options.profile instanceof Error) throw options.profile;
      return options.profile === undefined
        ? { userId: "u1", role: "member", status: "active", consentAt: null }
        : options.profile;
    },
  };
  return { service: new DefaultSignInService(sessions, profiles), calls };
}

afterEach(() => vi.restoreAllMocks());

describe("DefaultSignInService.signIn", () => {
  it("signs in an active account and returns its role, reading the profile with the new token", async () => {
    const { service, calls } = setup({
      profile: { userId: "u1", role: "admin", status: "active", consentAt: null },
    });
    await expect(service.signIn(cookies, credentials)).resolves.toEqual({
      kind: "signed_in",
      role: "admin",
    });
    expect(calls.profile).toEqual([{ token: "tok", userId: "u1" }]);
    expect(calls.signOut).toBe(0);
  });

  it("refuses when Auth refuses, without reading a profile or signing out", async () => {
    const { service, calls } = setup({ signedIn: null });
    await expect(service.signIn(cookies, credentials)).resolves.toEqual({ kind: "refused" });
    expect(calls.profile).toEqual([]);
    expect(calls.signOut).toBe(0);
  });

  it("says deactivated after a right password, and ends the new session", async () => {
    const { service, calls } = setup({
      profile: { userId: "u1", role: "member", status: "deactivated", consentAt: null },
    });
    await expect(service.signIn(cookies, credentials)).resolves.toEqual({ kind: "deactivated" });
    expect(calls.signOut).toBe(1);
  });

  it.each([
    ["no profile (a self sign-up)", null],
    [
      "a role the app does not know",
      { userId: "u1", role: "superuser", status: "active", consentAt: null },
    ],
  ])(
    "refuses an account with %s, like a wrong password, and ends the session",
    async (_case, profile) => {
      const { service, calls } = setup({ profile });
      await expect(service.signIn(cookies, credentials)).resolves.toEqual({ kind: "refused" });
      expect(calls.signOut).toBe(1);
    },
  );

  it("ends the new session when the profile cannot be read, then fails", async () => {
    const { service, calls } = setup({ profile: new Error("database down") });
    await expect(service.signIn(cookies, credentials)).rejects.toThrow("database down");
    expect(calls.signOut).toBe(1);
  });

  it("still answers when ending the refused session fails, and logs it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { service } = setup({
      profile: { userId: "u1", role: "member", status: "deactivated", consentAt: null },
      signOutError: new Error("sign-out failed: fetch failed"),
    });
    await expect(service.signIn(cookies, credentials)).resolves.toEqual({ kind: "deactivated" });
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe("DefaultSignInService.signOut", () => {
  it("ends the session", async () => {
    const { service, calls } = setup();
    await service.signOut(cookies);
    expect(calls.signOut).toBe(1);
  });

  it("succeeds even when Auth cannot revoke the session, and logs it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { service } = setup({ signOutError: new Error("sign-out failed: fetch failed") });
    await expect(service.signOut(cookies)).resolves.toBeUndefined();
    expect(String(warn.mock.calls[0]?.[0])).toContain("could not revoke a session");
  });
});
