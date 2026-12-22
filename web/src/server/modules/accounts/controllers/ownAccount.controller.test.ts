import { beforeEach, describe, expect, it, vi } from "vitest";
import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { type Caller, callAs } from "@/test/permissions";
import type { OwnAccountRepository } from "../interfaces/accounts.interface";
import { DefaultOwnAccountService } from "../services/ownAccount.service";
import { createOwnAccountController } from "./ownAccount.controller";

// GET and PATCH /api/account (#364): the controller and service behind the real withAuth, wrapped as
// app/api/account/route.ts does. Faked: who is signed in, and the database.
vi.mock("@/server/modules/auth", async () => (await import("@/test/permissions")).fakeAuthModule);

const profiles = new Map<string, { name: string; email: string }>();

const repository: OwnAccountRepository = {
  read: async (_token, userId) => profiles.get(userId) ?? null,
  rename: async (userId, name) => {
    const profile = profiles.get(userId);
    if (!profile) return false;
    profiles.set(userId, { ...profile, name });
    return true;
  },
};
const controller = createOwnAccountController(new DefaultOwnAccountService(repository));
const GET = withErrorHandler(withAuth(controller.read));
const PATCH = withErrorHandler(withAuth(controller.rename));

const url = "http://localhost/api/account";
const get = (caller: Caller) => callAs(caller, GET, { url });
const patch = (caller: Caller, body?: unknown) =>
  callAs(caller, PATCH, { url, method: "PATCH", body });
const nameOf = (userId: string) => profiles.get(userId)?.name;

beforeEach(() => {
  profiles.clear();
  profiles.set("member-user", { name: "Member", email: "member@rmit.edu.vn" });
  profiles.set("admin-user", { name: "Admin", email: "admin@rmit.edu.vn" });
});

describe("GET /api/account", () => {
  it("answers the signed-in person's own account, not cached", async () => {
    const response = await get("member");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      name: "Member",
      email: "member@rmit.edu.vn",
      role: "member",
      avatarUrl: null,
    });
  });

  it("answers before the privacy notice is accepted", async () => {
    expect((await callAs("member", GET, { url, consentAt: null })).status).toBe(200);
  });

  it("answers 500 when the person has no profile", async () => {
    expect((await get("ebmb")).status).toBe(500);
  });

  it("answers 500, not 400, when a stored value breaks the contract", async () => {
    profiles.set("member-user", { name: "", email: "member@rmit.edu.vn" });
    expect((await get("member")).status).toBe(500);
  });
});

describe("PATCH /api/account", () => {
  it("renames the signed-in person only, trimmed, and answers the account", async () => {
    const response = await patch("member", { name: "  Nguyễn Văn An  " });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toMatchObject({ name: "Nguyễn Văn An", role: "member" });
    expect(nameOf("member-user")).toBe("Nguyễn Văn An");
    expect(nameOf("admin-user")).toBe("Admin");
  });

  it("drops a role, status, email and user id in the body (TC3 of #361)", async () => {
    const response = await patch("member", {
      name: "New",
      role: "admin",
      status: "deactivated",
      email: "other@rmit.edu.vn",
      userId: "admin-user",
    });
    await expect(response.json()).resolves.toEqual({
      name: "New",
      email: "member@rmit.edu.vn",
      role: "member",
      avatarUrl: null,
    });
    expect(nameOf("admin-user")).toBe("Admin");
  });

  it.each([
    ["an empty name", { name: "" }],
    ["only spaces", { name: "   " }],
    ["81 characters", { name: "a".repeat(81) }],
    ["no name", { role: "admin" }],
    ["a name that is not text", { name: 5 }],
    ["no body", undefined],
  ])("answers 400 for %s and changes nothing", async (_label, body) => {
    const response = await patch("member", body);
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: "invalid_request" });
    expect(nameOf("member-user")).toBe("Member");
  });

  it.each(["guest", "deactivated"] as const)("answers 401 for %s", async (caller) => {
    expect((await patch(caller, { name: "New" })).status).toBe(401);
    expect(nameOf("member-user")).toBe("Member");
  });

  it("answers 500 when the person has no profile", async () => {
    expect((await patch("ebmb", { name: "New" })).status).toBe(500);
  });
});
