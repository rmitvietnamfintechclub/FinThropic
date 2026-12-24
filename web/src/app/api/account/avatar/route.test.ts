import { beforeEach, describe, expect, it, vi } from "vitest";
import { callAs } from "@/test/permissions";

// POST and DELETE /api/account/avatar (#365): the route file picks the real controller or the mock.
// Who may call them is in the permission matrix (src/test/permissions.test.ts); what they answer is
// in ownAccount.controller.test.ts.
const fakes = vi.hoisted(() => ({ mockOn: false, answered: [] as string[] }));
const answer = vi.hoisted(
  () => (name: string) => async () => (fakes.answered.push(name), Response.json({})),
);

vi.mock("@/server/modules/auth", async () => (await import("@/test/permissions")).fakeAuthModule);
vi.mock("@/server/modules/accounts", () => ({
  ownAccountController: { saveAvatar: answer("real POST"), removeAvatar: answer("real DELETE") },
}));
vi.mock("@/server/mock/config", () => ({ mockEnabled: () => fakes.mockOn }));
vi.mock("@/server/mock/accountHandlers", () => ({
  mockSaveAvatar: answer("mock POST"),
  mockRemoveAvatar: answer("mock DELETE"),
}));

const { DELETE, POST } = await import("./route");

const url = "http://localhost/api/account/avatar";
const callBoth = async () => {
  await callAs("member", POST, { url, body: {} });
  await callAs("member", DELETE, { url, method: "DELETE" });
};

beforeEach(() => {
  fakes.mockOn = false;
  fakes.answered = [];
});

describe("/api/account/avatar", () => {
  it("uses the real picture while the mock is off", async () => {
    await callBoth();
    expect(fakes.answered).toEqual(["real POST", "real DELETE"]);
  });

  it("lets the mock answer while it is on, and never touches the real picture", async () => {
    fakes.mockOn = true;
    await callBoth();
    expect(fakes.answered).toEqual(["mock POST", "mock DELETE"]);
  });
});
