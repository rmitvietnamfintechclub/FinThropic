import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/server/config/database.types";
import { SupabaseSpendRepository } from "./spend.repository";

function fakeClient(answer: { data: unknown; error: { message: string } | null }) {
  const calls: unknown[] = [];
  const client = {
    rpc: async (...args: unknown[]) => {
      calls.push(args);
      return answer;
    },
  } as unknown as SupabaseClient<Database>;
  return { client: () => client, calls };
}

describe("SupabaseSpendRepository", () => {
  it("runs ai_spend with the month start and reads its row", async () => {
    const { client, calls } = fakeClient({
      data: [{ month_usd: "15.000000", total_usd: 21 }],
      error: null,
    });
    await expect(
      new SupabaseSpendRepository(client).totals("2026-11-30T17:00:00.000Z"),
    ).resolves.toEqual({ monthUsd: 15, totalUsd: 21 });
    expect(calls).toEqual([["ai_spend", { p_month_start: "2026-11-30T17:00:00.000Z" }]]);
  });

  it("reads no row as nothing spent", async () => {
    const { client } = fakeClient({ data: [], error: null });
    await expect(new SupabaseSpendRepository(client).totals("x")).resolves.toEqual({
      monthUsd: 0,
      totalUsd: 0,
    });
  });

  it("throws when the database refuses", async () => {
    const { client } = fakeClient({ data: null, error: { message: "permission denied" } });
    await expect(new SupabaseSpendRepository(client).totals("x")).rejects.toThrow(
      "ai spend read failed: permission denied",
    );
  });
});
