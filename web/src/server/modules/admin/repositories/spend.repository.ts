import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createAdminClient } from "@/server/config/supabase";
import type { SpendRepository } from "../interfaces/admin.interface";

// Repository: ai_spend (20261231090000_ai_spend.sql) adds up messages.cost_usd in the database, so
// no page of messages is read here. Only the secret key may run it, so this uses the admin client;
// it is reached only from an Admin's request (withRole(["admin"])).
export class SupabaseSpendRepository implements SpendRepository {
  constructor(private readonly client: () => SupabaseClient<Database> = createAdminClient) {}

  async totals(monthStart: string): Promise<{ monthUsd: number; totalUsd: number }> {
    const { data, error } = await this.client().rpc("ai_spend", { p_month_start: monthStart });
    if (error) throw new Error(`ai spend read failed: ${error.message}`);
    const row = data.at(0);
    // A numeric can arrive as a string from some drivers; Number reads both.
    return { monthUsd: Number(row?.month_usd ?? 0), totalUsd: Number(row?.total_usd ?? 0) };
  }
}
