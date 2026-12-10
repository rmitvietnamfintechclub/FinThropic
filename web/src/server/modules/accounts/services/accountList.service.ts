import "server-only";
import type { UserQueryDto } from "@/contracts/accounts.dto";
import type {
  AccountListReader,
  AccountPage,
  AccountsService,
} from "../interfaces/accounts.interface";

// Service: the account list on the Admin screen (#246). It turns the screen's query into a filter in
// stored values; the reader filters, counts and pages in one place, so the total always matches the
// filter.
export class DefaultAccountListService implements Pick<AccountsService, "listAccounts"> {
  constructor(private readonly reader: AccountListReader) {}

  async listAccounts(query: UserQueryDto): Promise<AccountPage> {
    const { accounts, total } = await this.reader.list({
      // " An " finds "An": spaces around a search are never meant.
      search: query.search.trim(),
      role: query.role ?? null,
      status: query.status ?? null,
      offset: (query.page - 1) * query.pageSize,
      limit: query.pageSize,
    });
    return { accounts, page: query.page, pageSize: query.pageSize, total };
  }
}
