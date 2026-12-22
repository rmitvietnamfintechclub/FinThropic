import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/server/config/database.types";
import { SupabaseOwnAccountRepository } from "./ownAccount.repository";

type Answer = { data: unknown; error: { message: string } | null };

// Two fake clients that share one list of calls, so a test sees which client did what: "user:<token>"
// is the person's own token, "admin" the secret key.
function repository(answer: Answer) {
  const calls: unknown[][] = [];
  const clientFor = (token: string) => {
    const step =
      (method: string) =>
      (...args: unknown[]) => (calls.push([`user:${token}`, method, ...args]), builder);
    const builder = {
      from: step("from"),
      select: step("select"),
      eq: step("eq"),
      maybeSingle: async () => answer,
    };
    return builder as unknown as SupabaseClient<Database>;
  };
  const admin = {
    rpc: async (...args: unknown[]) => (calls.push(["admin", "rpc", ...args]), answer),
  } as unknown as SupabaseClient<Database>;
  return { accounts: new SupabaseOwnAccountRepository(clientFor, () => admin), calls };
}

describe("SupabaseOwnAccountRepository.read", () => {
  it("reads only the name and email of the caller's own row, with the caller's token", async () => {
    const stored = { name: "An", email: "an@rmit.edu.vn" };
    const { accounts, calls } = repository({ data: stored, error: null });
    await expect(accounts.read("tok", "u1")).resolves.toEqual(stored);
    expect(calls).toEqual([
      ["user:tok", "from", "profiles"],
      ["user:tok", "select", "name, email"],
      ["user:tok", "eq", "user_id", "u1"],
    ]);
  });

  it("returns null when the person has no profile", async () => {
    const { accounts } = repository({ data: null, error: null });
    await expect(accounts.read("tok", "u1")).resolves.toBeNull();
  });

  it("throws when the database answers with an error", async () => {
    const { accounts } = repository({ data: null, error: { message: "timeout" } });
    await expect(accounts.read("tok", "u1")).rejects.toThrow("profiles read failed: timeout");
  });
});

describe("SupabaseOwnAccountRepository.rename", () => {
  it("calls rename_own_profile with the user id and the name only", async () => {
    const { accounts, calls } = repository({ data: "An", error: null });
    await expect(accounts.rename("u1", "An")).resolves.toBe(true);
    expect(calls).toEqual([
      ["admin", "rpc", "rename_own_profile", { p_user_id: "u1", p_name: "An" }],
    ]);
  });

  it("returns false when there is no such profile", async () => {
    const { accounts } = repository({ data: null, error: null });
    await expect(accounts.rename("u1", "An")).resolves.toBe(false);
  });

  it("throws when the call fails", async () => {
    const { accounts } = repository({ data: null, error: { message: "timeout" } });
    await expect(accounts.rename("u1", "An")).rejects.toThrow("rename_own_profile failed: timeout");
  });
});
