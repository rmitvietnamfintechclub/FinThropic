import { describe, expect, it } from "vitest";
import type { UserQueryDto } from "@/contracts/accounts.dto";
import type { AuthedContext } from "@/server/middlewares/withAuth";
import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import type { Account, AccountPage } from "../interfaces/accounts.interface";
import { createUserListController } from "./userList.controller";

const context: AuthedContext = {
  requestId: "r1",
  session: { userId: "admin-1", role: "admin", accessToken: "tok" },
};

const account = (change: Partial<Account> = {}): Account => ({
  id: "0b7c1a52-9a3e-4f43-8d0e-6f1d2c3b4a51",
  name: "Nguyen Van An",
  email: "s3999001@rmit.edu.vn",
  role: "member",
  status: "active",
  semester: "2026C",
  lastSignInAt: "2026-12-08 01:02:03.456789+00",
  createdAt: "2026-12-02 03:04:05.123456+00",
  ...change,
});

// A fake service that records each query and answers one page with the given accounts.
function controller(accounts: Account[] = [account()], total = accounts.length) {
  const queries: UserQueryDto[] = [];
  const { list } = createUserListController({
    async listAccounts(query): Promise<AccountPage> {
      queries.push(query);
      return { accounts, page: query.page, pageSize: query.pageSize, total };
    },
  });
  // Through withErrorHandler, as the route runs it, so a thrown error becomes its real status.
  const get = (search = "") =>
    withErrorHandler((request, base) => list(request, { ...base, ...context }))(
      new Request(`http://localhost/api/users${search}`),
    );
  return { get, queries };
}

describe("user list controller: the query", () => {
  it("passes the search and both filters to the service, with the contract's paging defaults", async () => {
    const { get, queries } = controller();
    await get("?search=An&role=ebmb&status=deactivated");
    expect(queries).toEqual([
      { search: "An", role: "ebmb", status: "deactivated", page: 1, pageSize: 20 },
    ]);
  });

  it("drops unknown parameters", async () => {
    const { get, queries } = controller();
    await get("?password=x&sort=name");
    expect(queries).toEqual([{ search: "", page: 1, pageSize: 20 }]);
  });

  it.each([
    ["a role the contract does not know", "?role=owner"],
    ["a status the contract does not know", "?status=banned"],
    ["a page of 0", "?page=0"],
    ["a page size over 100", "?pageSize=101"],
    ["a search over 200 characters", `?search=${"a".repeat(201)}`],
  ])("answers 400 invalid_request for %s, and never asks the service", async (_what, search) => {
    const { get, queries } = controller();
    const response = await get(search);
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: "invalid_request" });
    expect(queries).toEqual([]);
  });
});

describe("user list controller: the page", () => {
  it("answers 200 with the page in the contract's shape, dates in ISO 8601 UTC, not cached", async () => {
    const { get } = controller([account()], 41);
    const response = await get("?page=3");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      items: [
        {
          id: "0b7c1a52-9a3e-4f43-8d0e-6f1d2c3b4a51",
          name: "Nguyen Van An",
          email: "s3999001@rmit.edu.vn",
          role: "member",
          status: "active",
          semester: "2026C",
          lastSignInAt: "2026-12-08T01:02:03.456Z",
          createdAt: "2026-12-02T03:04:05.123Z",
        },
      ],
      page: 3,
      pageSize: 20,
      total: 41,
    });
  });

  it("shows an invited person who never signed in with a null last sign-in", async () => {
    const { get } = controller([account({ lastSignInAt: null })]);
    const body = await (await get()).json();
    expect(body.items[0].lastSignInAt).toBeNull();
  });

  it("answers an empty page past the end with the real total", async () => {
    const { get } = controller([], 7);
    await expect((await get("?page=9")).json()).resolves.toEqual({
      items: [],
      page: 9,
      pageSize: 20,
      total: 7,
    });
  });

  it("answers 500, not 400, when a stored account breaks the contract", async () => {
    const { get } = controller([account({ role: "owner" })]);
    const response = await get();
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toMatchObject({ error: "internal_error" });
  });
});
