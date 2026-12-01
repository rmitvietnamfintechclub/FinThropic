import { describe, expect, it } from "vitest";
import type { ProfileRepository, StoredProfile } from "@/server/modules/accounts";
import { AuthError } from "../errors";
import type { SessionRepository } from "../interfaces/auth.interface";
import { DefaultAuthService } from "./auth.service";

const signedIn = new Request("http://localhost/x", { headers: { authorization: "Bearer tok" } });
const anonymous = new Request("http://localhost/x");

// Fakes: the token "tok" belongs to u1 unless the test says otherwise; the profile is what the test gives.
function service(options: { userId?: string | null; profile?: StoredProfile | null } = {}) {
  const calls = { verify: 0, profile: [] as { token: string; userId: string }[] };
  const sessions: SessionRepository = {
    async verifyAccessToken() {
      calls.verify += 1;
      return options.userId === undefined ? "u1" : options.userId;
    },
  };
  const profiles: ProfileRepository = {
    async findOwn(token, userId) {
      calls.profile.push({ token, userId });
      return options.profile === undefined
        ? { userId: "u1", role: "member", status: "active" }
        : options.profile;
    },
  };
  return { auth: new DefaultAuthService(sessions, profiles), calls };
}

describe("DefaultAuthService.getSession", () => {
  it("returns the session of an active person, with their token", async () => {
    const { auth, calls } = service();
    await expect(auth.getSession(signedIn)).resolves.toEqual({
      userId: "u1",
      role: "member",
      accessToken: "tok",
    });
    expect(calls.profile).toEqual([{ token: "tok", userId: "u1" }]);
  });

  it("is null without a token, and never calls Supabase", async () => {
    const { auth, calls } = service();
    await expect(auth.getSession(anonymous)).resolves.toBeNull();
    expect(calls.verify).toBe(0);
  });

  it("is null when Auth refuses the token, and never reads a profile", async () => {
    const { auth, calls } = service({ userId: null });
    await expect(auth.getSession(signedIn)).resolves.toBeNull();
    expect(calls.profile).toEqual([]);
  });

  it("is null for an auth user without a profile (for example a self sign-up)", async () => {
    const { auth } = service({ profile: null });
    await expect(auth.getSession(signedIn)).resolves.toBeNull();
  });

  it("is null for a deactivated account", async () => {
    const { auth } = service({ profile: { userId: "u1", role: "admin", status: "deactivated" } });
    await expect(auth.getSession(signedIn)).resolves.toBeNull();
  });

  it("is null for a role the app does not know", async () => {
    const { auth } = service({ profile: { userId: "u1", role: "superuser", status: "active" } });
    await expect(auth.getSession(signedIn)).resolves.toBeNull();
  });
});

describe("DefaultAuthService.requireRole", () => {
  it("returns the session when the role is allowed", async () => {
    const { auth } = service({ profile: { userId: "u1", role: "admin", status: "active" } });
    await expect(auth.requireRole(signedIn, ["admin"])).resolves.toMatchObject({ role: "admin" });
  });

  it("throws 401 unauthorized when there is no session", async () => {
    const { auth } = service();
    await expect(auth.requireRole(anonymous, ["admin"])).rejects.toMatchObject({
      status: 401,
      code: "unauthorized",
    });
  });

  it("throws 403 forbidden when the role is not allowed", async () => {
    const { auth } = service();
    const error = await auth.requireRole(signedIn, ["admin"]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AuthError);
    expect(error).toMatchObject({ status: 403, code: "forbidden" });
  });
});
