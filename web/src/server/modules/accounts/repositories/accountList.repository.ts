import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createAdminClient } from "@/server/config/supabase";
import type {
  Account,
  AccountListFilter,
  AccountListReader,
} from "../interfaces/accounts.interface";

type Row = Database["public"]["Functions"]["list_accounts"]["Returns"][number];

// Repository: the account list on the Admin screen (#246). When people last signed in is only in
// auth.users, which the secret key cannot read, so this calls list_accounts
// (20261215074536_list_accounts.sql): one query that joins it, filters, counts and pages. Only the
// secret key may run it, and it is reached only from an Admin's request (ADR 0005).
export class SupabaseAccountListReader implements AccountListReader {
  constructor(private readonly client: () => SupabaseClient<Database> = createAdminClient) {}

  async list(filter: AccountListFilter): Promise<{ accounts: Account[]; total: number }> {
    const rows = await this.call(filter);
    if (rows.length > 0) return { accounts: rows.map(toAccount), total: rows[0].total };

    // An empty page carries no total: the count is on the rows. Past the last page, ask again for
    // the first row only, so the screen still learns how many match.
    if (filter.offset === 0) return { accounts: [], total: 0 };
    const [first] = await this.call({ ...filter, offset: 0, limit: 1 });
    return { accounts: [], total: first?.total ?? 0 };
  }

  private async call(filter: AccountListFilter): Promise<Row[]> {
    const { data, error } = await this.client().rpc("list_accounts", {
      p_search: filter.search,
      // A filter left out means every value (the function's default is null).
      ...(filter.role === null ? {} : { p_role: filter.role }),
      ...(filter.status === null ? {} : { p_status: filter.status }),
      p_limit: filter.limit,
      p_offset: filter.offset,
    });
    if (error) throw new Error(`list_accounts failed: ${error.message}`);
    return data ?? [];
  }
}

function toAccount(row: Row): Account {
  return {
    id: row.user_id,
    name: row.name,
    email: row.email,
    role: row.role,
    status: row.status,
    semester: row.semester,
    createdAt: row.created_at,
    lastSignInAt: row.last_sign_in_at,
  };
}
