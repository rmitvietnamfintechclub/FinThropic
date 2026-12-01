// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { accountDtoSchema, avatarRequestDtoSchema } from "@/contracts/accounts.dto";
import { withErrorHandler, type Handler } from "@/server/middlewares/withErrorHandler";
import * as account from "./accountHandlers";
import { mockGetAccount, mockRemoveAvatar, mockSaveAvatar } from "./accountHandlers";
import { resetMockAccounts } from "./accountStore";
import { CONSENT_COOKIE, SESSION_COOKIE, setCookie } from "./session";

const env = vi.hoisted(() => ({
  MOCK_AUTH_ENABLED: true,
  NODE_ENV: "development",
  SUPABASE_SECRET_KEY: "test-secret",
  MOCK_AUTH_ACCOUNTS: JSON.stringify([
    { email: "member@example.com", password: "member-test-pass", role: "member" },
  ]),
}));
vi.mock("@/server/config/env", () => ({ getEnv: () => env }));

const PNG = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString("base64")}`;
const pair = (value: string) => value.split(";")[0];
const signedIn = () =>
  `${pair(setCookie(SESSION_COOKIE, "member@example.com"))}; ${pair(setCookie(CONSENT_COOKIE, ["member@example.com"]))}`;

const call = (handler: Handler, cookie: string, body?: object) =>
  withErrorHandler(handler)(
    new Request("http://localhost/api/account/avatar", {
      method: "POST",
      headers: { cookie },
      body: body && JSON.stringify(body),
    }),
  );

beforeEach(resetMockAccounts);

describe("mock profile photo", () => {
  it("refuses a guest", async () => {
    for (const handler of [mockSaveAvatar, mockRemoveAvatar]) {
      expect((await call(handler, "", { image: PNG })).status).toBe(401);
    }
  });

  it("saves a picture, then removes it", async () => {
    await call(mockSaveAvatar, signedIn(), { image: PNG });
    const saved = accountDtoSchema.parse(await (await call(mockGetAccount, signedIn())).json());
    expect(saved.avatarUrl).toBe(PNG);
    const removed = await (await call(mockRemoveAvatar, signedIn())).json();
    expect(removed.avatarUrl).toBeNull();
  });

  it.each([
    ["an SVG", "data:image/svg+xml;base64,PHN2Zz4="],
    ["a web address", "https://example.com/me.png"],
    ["text named as a picture", "data:image/png;base64,aGVsbG8="],
    ["a picture that is too large", `data:image/png;base64,${"A".repeat(200_000)}`],
  ])("refuses %s", async (_label, image) => {
    expect((await call(mockSaveAvatar, signedIn(), { image })).status).toBe(400);
  });

  it("accepts only a data picture in a request, and never another site", () => {
    expect(avatarRequestDtoSchema.safeParse({ image: "/api/x" }).success).toBe(false);
    const account = { name: "A", email: "a@example.com", role: "member" };
    expect(accountDtoSchema.safeParse({ ...account, avatarUrl: "//evil.test/a" }).success).toBe(
      false,
    );
  });
});

describe("mock account permissions", () => {
  it.each(Object.entries(account))("%s refuses a guest", async (_name, handler) => {
    expect((await call(handler, "", {})).status).toBe(401);
  });
});
