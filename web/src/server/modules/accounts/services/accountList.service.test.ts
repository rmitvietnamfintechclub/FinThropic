import { describe, expect, it } from "vitest";
import { userQueryDtoSchema } from "@/contracts/accounts.dto";
import type { Account, AccountListFilter } from "../interfaces/accounts.interface";
import { DefaultAccountListService } from "./accountList.service";

// A reader that remembers each filter and answers a fixed page.
function service(accounts: Account[] = [], total = accounts.length) {
  const filters: AccountListFilter[] = [];
  const list = new DefaultAccountListService({
    async list(filter) {
      filters.push(filter);
      return { accounts, total };
    },
  });
  return { list, filters };
}

/** The query exactly as the route reads it from the URL. */
const query = (params: Record<string, string> = {}) => userQueryDtoSchema.parse(params);

describe("DefaultAccountListService.listAccounts", () => {
  it("asks for every account, first page, when nothing is set", async () => {
    const { list, filters } = service();
    await list.listAccounts(query());
    expect(filters).toEqual([{ search: "", role: null, status: null, offset: 0, limit: 20 }]);
  });

  it("trims the search, and passes the role and status as stored values", async () => {
    const { list, filters } = service();
    await list.listAccounts(query({ search: "  An  ", role: "admin", status: "deactivated" }));
    expect(filters[0]).toMatchObject({ search: "An", role: "admin", status: "deactivated" });
  });

  it("turns the page into an offset", async () => {
    const { list, filters } = service();
    await list.listAccounts(query({ page: "3", pageSize: "50" }));
    expect(filters[0]).toMatchObject({ offset: 100, limit: 50 });
  });

  it("returns the page it was asked for with the reader's total", async () => {
    const { list } = service([], 41);
    await expect(list.listAccounts(query({ page: "3" }))).resolves.toEqual({
      accounts: [],
      page: 3,
      pageSize: 20,
      total: 41,
    });
  });
});
