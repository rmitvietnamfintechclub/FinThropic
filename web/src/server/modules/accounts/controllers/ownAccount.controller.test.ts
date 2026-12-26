import { beforeEach, describe, expect, it, vi } from "vitest";
import { withAuth } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import { type Caller, callAs } from "@/test/permissions";
import type { AvatarRepository, OwnAccountRepository } from "../interfaces/accounts.interface";
import { DefaultOwnAccountService } from "../services/ownAccount.service";
import { createOwnAccountController } from "./ownAccount.controller";

// GET and PATCH /api/account (#364) and the picture routes under it (#365): the controller and service
// behind the real withAuth, wrapped as the route files do. Faked: who is signed in, the database and
// Storage.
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
// Each picture under the user id it was saved for, with the token that saved it.
const pictures = new Map<string, { bytes: Uint8Array<ArrayBuffer>; type: string; token: string }>();
const storage = { down: false, savedAt: "2026-12-25T03:00:00.000Z" };
const whenUp = <T>(answer: T): T => {
  if (storage.down) throw new Error("Storage is down");
  return answer;
};
const avatars: AvatarRepository = {
  savedAt: async (_token, userId) => whenUp(pictures.has(userId) ? storage.savedAt : null),
  read: async (_token, userId) => whenUp(pictures.get(userId)?.bytes ?? null),
  save: async (token, userId, avatar) => void whenUp(pictures.set(userId, { ...avatar, token })),
  remove: async (_token, userId) => void whenUp(pictures.delete(userId)),
};

const controller = createOwnAccountController(new DefaultOwnAccountService(repository, avatars));
const GET = withErrorHandler(withAuth(controller.read));
const PATCH = withErrorHandler(withAuth(controller.rename));
const POST_AVATAR = withErrorHandler(withAuth(controller.saveAvatar));
const DELETE_AVATAR = withErrorHandler(withAuth(controller.removeAvatar));
const GET_AVATAR = withErrorHandler(withAuth(controller.showAvatar));

const url = "http://localhost/api/account";
const get = (caller: Caller) => callAs(caller, GET, { url });
const patch = (caller: Caller, body?: unknown) =>
  callAs(caller, PATCH, { url, method: "PATCH", body });
const nameOf = (userId: string) => profiles.get(userId)?.name;

// The first bytes of each kind of file, and a few more.
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3];
const WEBP = [...Buffer.from("RIFF1234WEBPVP8 ")];
const SVG = [...Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')];
const dataUrl = (type: string, bytes: number[]) =>
  `data:${type};base64,${Buffer.from(bytes).toString("base64")}`;

const avatarUrl = `${url}/avatar`;
const postAvatar = (caller: Caller, body?: unknown) =>
  callAs(caller, POST_AVATAR, { url: avatarUrl, method: "POST", body });
const deleteAvatar = (caller: Caller) =>
  callAs(caller, DELETE_AVATAR, { url: avatarUrl, method: "DELETE" });
const showAvatar = (caller: Caller, id: string) =>
  callAs(caller, GET_AVATAR, { url: `${avatarUrl}/${id}` });
const keep = (userId: string, bytes: number[]) =>
  pictures.set(userId, { bytes: new Uint8Array(bytes), type: "image/png", token: "" });

beforeEach(() => {
  storage.down = false;
  pictures.clear();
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

describe("the picture in GET /api/account", () => {
  it("is a path on this site that changes when the picture does", async () => {
    keep("member-user", PNG);
    const first = (await (await get("member")).json()).avatarUrl;
    expect(first).toBe(`/api/account/avatar/member-user?v=${Date.parse(storage.savedAt)}`);
    storage.savedAt = "2026-12-25T04:00:00.000Z";
    expect((await (await get("member")).json()).avatarUrl).not.toBe(first);
  });

  it("is null, and the account still opens, when Storage does not answer", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    keep("member-user", PNG);
    storage.down = true;
    const response = await get("member");
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ name: "Member", avatarUrl: null });
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});

describe("POST /api/account/avatar", () => {
  it.each([
    ["image/jpeg", JPEG],
    ["image/png", PNG],
    ["image/webp", WEBP],
  ])("saves a %s for the signed-in person, with their token", async (type, bytes) => {
    const response = await postAvatar("member", { image: dataUrl(type, bytes) });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      name: "Member",
      email: "member@rmit.edu.vn",
      role: "member",
      avatarUrl: expect.stringMatching(/^\/api\/account\/avatar\/member-user\?v=\d+$/),
    });
    expect([...pictures]).toEqual([
      ["member-user", { type, bytes: new Uint8Array(bytes), token: "member-token" }],
    ]);
  });

  it("replaces the picture before", async () => {
    keep("member-user", PNG);
    await postAvatar("member", { image: dataUrl("image/jpeg", JPEG) });
    expect(pictures.get("member-user")?.bytes).toEqual(new Uint8Array(JPEG));
  });

  it("ignores a user id in the body: nobody saves a picture for someone else", async () => {
    await postAvatar("member", { image: dataUrl("image/png", PNG), userId: "admin-user" });
    expect([...pictures.keys()]).toEqual(["member-user"]);
  });

  it.each([
    ["an SVG", { image: dataUrl("image/svg+xml", SVG) }],
    ["an SVG called a PNG", { image: dataUrl("image/png", SVG) }],
    ["a JPEG called a PNG", { image: dataUrl("image/png", JPEG) }],
    [
      "a RIFF file that is not a WebP",
      { image: dataUrl("image/webp", [...Buffer.from("RIFF1234WAVEfmt ")]) },
    ],
    ["a file shorter than its signature", { image: dataUrl("image/png", PNG.slice(0, 4)) }],
    [
      "a picture that is too long",
      { image: dataUrl("image/png", [...PNG, ...Array(150_000).fill(0)]) },
    ],
    ["a web address", { image: "https://example.test/a.png" }],
    ["no picture", {}],
    ["no body", undefined],
  ])("answers 400 for %s and keeps the picture before", async (_label, body) => {
    keep("member-user", PNG);
    const response = await postAvatar("member", body);
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: "invalid_request" });
    expect(pictures.get("member-user")?.bytes).toEqual(new Uint8Array(PNG));
  });

  it.each(["guest", "deactivated"] as const)("answers 401 for %s", async (caller) => {
    const response = await postAvatar(caller, { image: dataUrl("image/png", PNG) });
    expect(response.status).toBe(401);
    expect(pictures.size).toBe(0);
  });

  it("answers 500 when Storage does not answer, never a false success", async () => {
    storage.down = true;
    expect((await postAvatar("member", { image: dataUrl("image/png", PNG) })).status).toBe(500);
  });
});

describe("DELETE /api/account/avatar", () => {
  it("removes the signed-in person's picture only, and goes back to the initials", async () => {
    keep("member-user", PNG);
    keep("admin-user", PNG);
    const response = await deleteAvatar("member");
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ name: "Member", avatarUrl: null });
    expect([...pictures.keys()]).toEqual(["admin-user"]);
  });

  it("answers 200 when there is no picture to remove", async () => {
    expect((await deleteAvatar("member")).status).toBe(200);
  });
});

describe("GET /api/account/avatar/:id", () => {
  it.each([
    ["image/jpeg", JPEG],
    ["image/png", PNG],
    ["image/webp", WEBP],
  ])("shows the person their own %s, not cached", async (type, bytes) => {
    keep("member-user", bytes);
    const response = await showAvatar("member", "member-user?v=1");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(type);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array(bytes));
  });

  it.each(["member", "ebmb", "admin"] as const)(
    "answers 404 when %s asks for someone else's picture",
    async (caller) => {
      keep("other-user", PNG);
      keep(`${caller}-user`, PNG);
      const response = await showAvatar(caller, "other-user");
      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toMatchObject({ error: "not_found" });
    },
  );

  it("answers 404 when there is no picture", async () => {
    expect((await showAvatar("member", "member-user")).status).toBe(404);
  });

  it("answers 404 for a stored file that is not a picture, whatever Storage calls it", async () => {
    keep("member-user", SVG);
    expect((await showAvatar("member", "member-user")).status).toBe(404);
  });

  it("answers 401 for a guest", async () => {
    keep("member-user", PNG);
    expect((await showAvatar("guest", "member-user")).status).toBe(401);
  });
});
