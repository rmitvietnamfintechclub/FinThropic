import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/server/config/database.types";
import { SupabaseAccountListReader } from "./accountList.repository";

type Answer = { data: unknown; error: { message: string } | null };

// A fake client whose rpc records each call and returns the next answer the test gives it.
function fakeClient(...answers: Answer[]) {
  const calls: unknown[][] = [];
  const client = {
    rpc: async (...args: unknown[]) => {
      calls.push(["rpc", ...args]);
      return answers.shift() ?? { data: [], error: null };
    },
  };
  return { client: () => client as unknown as SupabaseClient<Database>, calls };
}

const row = {
  user_id: "00000000-0000-0000-0000-0000000000b1",
  name: "Nguyen Van An",
  email: "s3999001@rmit.edu.vn",
  role: "member",
  status: "active",
  semester: "2026C",
  created_at: "2026-12-01 03:04:05.123456+00",
  last_sign_in_at: null,
  total: 7,
};

const everyone = { search: "", role: null, status: null, offset: 0, limit: 20 };

describe("SupabaseAccountListReader.list", () => {
  it("calls list_accounts with the page, leaves out the filters not set, and maps each row", async () => {
    const { client, calls } = fakeClient({ data: [row], error: null });
    await expect(new SupabaseAccountListReader(client).list(everyone)).resolves.toEqual({
      accounts: [
        {
          id: row.user_id,
          name: "Nguyen Van An",
          email: "s3999001@rmit.edu.vn",
          role: "member",
          status: "active",
          semester: "2026C",
          createdAt: row.created_at,
          lastSignInAt: null,
        },
      ],
      total: 7,
    });
    expect(calls).toEqual([["rpc", "list_accounts", { p_search: "", p_limit: 20, p_offset: 0 }]]);
  });

  it("passes the role and status filters when they are set", async () => {
    const { client, calls } = fakeClient({ data: [row], error: null });
    await new SupabaseAccountListReader(client).list({
      search: "an",
      role: "member",
      status: "active",
      offset: 40,
      limit: 20,
    });
    expect(calls).toEqual([
      [
        "rpc",
        "list_accounts",
        { p_search: "an", p_role: "member", p_status: "active", p_limit: 20, p_offset: 40 },
      ],
    ]);
  });

  it("answers no accounts and a total of 0 when nothing matches, with one call", async () => {
    const { client, calls } = fakeClient({ data: [], error: null });
    await expect(new SupabaseAccountListReader(client).list(everyone)).resolves.toEqual({
      accounts: [],
      total: 0,
    });
    expect(calls).toHaveLength(1);
  });

  it("past the last page, asks again for the first row to keep the real total", async () => {
    const { client, calls } = fakeClient({ data: [], error: null }, { data: [row], error: null });
    await expect(
      new SupabaseAccountListReader(client).list({ ...everyone, role: "member", offset: 100 }),
    ).resolves.toEqual({ accounts: [], total: 7 });
    expect(calls[1]).toEqual([
      "rpc",
      "list_accounts",
      { p_search: "", p_role: "member", p_limit: 1, p_offset: 0 },
    ]);
  });

  it("throws when the call fails, without the filter in the message", async () => {
    const { client } = fakeClient({ data: null, error: { message: "timeout" } });
    await expect(
      new SupabaseAccountListReader(client).list({ ...everyone, search: "an@rmit.edu.vn" }),
    ).rejects.toThrow(/^list_accounts failed: timeout$/);
  });
});
