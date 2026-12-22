import { beforeEach, describe, expect, it, vi } from "vitest";
import { callAs } from "@/test/permissions";

// GET and PATCH /api/account (#364): the route file picks the real controller or the mock. Who may
// call them is in the permission matrix (src/test/permissions.test.ts); what they answer is in
// ownAccount.controller.test.ts.
const fakes = vi.hoisted(() => ({ mockOn: false, answered: [] as string[] }));
const answer = vi.hoisted(
  () => (name: string) => async () => (fakes.answered.push(name), Response.json({})),
);

vi.mock("@/server/modules/auth", async () => (await import("@/test/permissions")).fakeAuthModule);
vi.mock("@/server/modules/accounts", () => ({
  ownAccountController: { read: answer("real GET"), rename: answer("real PATCH") },
}));
vi.mock("@/server/mock/config", () => ({ mockEnabled: () => fakes.mockOn }));
vi.mock("@/server/mock/accountHandlers", () => ({
  mockGetAccount: answer("mock GET"),
  mockUpdateAccount: answer("mock PATCH"),
}));

const { GET, PATCH } = await import("./route");

const url = "http://localhost/api/account";
const callBoth = async () => {
  await callAs("member", GET, { url });
  await callAs("member", PATCH, { url, method: "PATCH", body: { name: "New" } });
};

beforeEach(() => {
  fakes.mockOn = false;
  fakes.answered = [];
});

describe("/api/account", () => {
  it("uses the real account while the mock is off", async () => {
    await callBoth();
    expect(fakes.answered).toEqual(["real GET", "real PATCH"]);
  });

  it("lets the mock answer while it is on, and never touches the real account", async () => {
    fakes.mockOn = true;
    await callBoth();
    expect(fakes.answered).toEqual(["mock GET", "mock PATCH"]);
  });
});
