import { afterEach, describe, expect, it, vi } from "vitest";
import { ContractError, HttpError } from "@/utils/http";
import {
  changePassword,
  getAccount,
  removeAvatar,
  signOut,
  updateAccount,
  uploadAvatar,
} from "./profileMenu.service";

// Contract test of the service: what arrives is parsed, so an unknown field is dropped and a
// wrong type is rejected.

const reply = (body: unknown, status = 200) => {
  const fetchMock = vi.fn<typeof fetch>(async () =>
    status === 204 ? new Response(null, { status }) : Response.json(body, { status }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};
afterEach(() => vi.unstubAllGlobals());

const ACCOUNT = { name: "Sample", email: "sample@example.com", role: "member", avatarUrl: null };
const CASES = [
  ["getAccount", () => getAccount(), ACCOUNT, { role: "owner" }],
  ["updateAccount", () => updateAccount({ name: "New" }), ACCOUNT, { name: 1 }],
  [
    "uploadAvatar",
    () => uploadAvatar("data:image/jpeg;base64,AAAA"),
    ACCOUNT,
    { avatarUrl: "//evil.test/a" },
  ],
  ["removeAvatar", () => removeAvatar(), ACCOUNT, { email: "not-an-email" }],
] as const;

describe("profile service", () => {
  it.each(CASES)(
    "%s drops an unknown field and rejects a wrong type",
    async (_name, call, good, bad) => {
      reply({ ...good, secret: "never kept" });
      await expect(call()).resolves.not.toHaveProperty("secret");
      reply({ ...good, ...bad });
      await expect(call()).rejects.toBeInstanceOf(ContractError);
    },
  );

  it.each([
    [
      "changePassword",
      () => changePassword({ currentPassword: "old-test-pass", newPassword: "new-test-pass" }),
      "POST",
      "/api/account/password",
    ],
    ["signOut", () => signOut(), "POST", "/api/auth/sign-out"],
  ] as const)(
    "%s calls its route, and only a 204 counts as done",
    async (_name, call, method, url) => {
      const fetchMock = reply(null, 204);
      await expect(call()).resolves.toBeNull();
      expect(fetchMock.mock.calls[0][0]).toBe(url);
      expect(fetchMock.mock.calls[0][1]?.method).toBe(method);
      reply({ error: "ai_unavailable" }, 503);
      await expect(call()).rejects.toBeInstanceOf(HttpError);
      reply({ unexpected: true });
      await expect(call()).rejects.toBeInstanceOf(ContractError);
    },
  );
});
