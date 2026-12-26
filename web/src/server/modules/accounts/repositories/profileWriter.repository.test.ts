import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/server/config/database.types";
import { EmailTakenError } from "../errors";
import { SupabaseProfileWriter } from "./profileWriter.repository";

type Answer = { data: unknown; error: { message: string; code?: string } | null };

// A fake client: every query method records its call and returns the same builder,
// and single ends the chain with the answer the test gives it.
function fakeClient(answer: Answer) {
  const calls: { method: string; args: unknown[] }[] = [];
  const builder = {
    from: (...args: unknown[]) => record("from", args),
    insert: (...args: unknown[]) => record("insert", args),
    select: (...args: unknown[]) => record("select", args),
    single: async () => {
      calls.push({ method: "single", args: [] });
      return answer;
    },
    rpc: async (...args: unknown[]) => {
      calls.push({ method: "rpc", args });
      return answer;
    },
  };
  function record(method: string, args: unknown[]) {
    calls.push({ method, args });
    return builder;
  }
  return { client: () => builder as unknown as SupabaseClient<Database>, calls };
}

const input = {
  name: "Nguyen Van An",
  email: "s3999001@rmit.edu.vn",
  role: "member",
  semester: "2026C",
} as const;

const row = {
  user_id: "u2",
  name: "Nguyen Van An",
  email: "s3999001@rmit.edu.vn",
  role: "member",
  status: "active",
  semester: "2026C",
  created_at: "2026-12-02 03:04:05.123456+00",
};

describe("SupabaseProfileWriter.insert", () => {
  it("inserts the profile for the new user and reads the row back", async () => {
    const { client, calls } = fakeClient({ data: row, error: null });
    await new SupabaseProfileWriter(client).insert("u2", input);
    expect(calls).toEqual([
      { method: "from", args: ["profiles"] },
      { method: "insert", args: [{ user_id: "u2", ...input }] },
      { method: "select", args: ["user_id, name, email, role, status, semester, created_at"] },
      { method: "single", args: [] },
    ]);
  });

  it("never sends a status or consent, so the database defaults apply", async () => {
    const { client, calls } = fakeClient({ data: row, error: null });
    await new SupabaseProfileWriter(client).insert("u2", input);
    const inserted = calls.find((call) => call.method === "insert")?.args[0];
    expect(inserted).not.toHaveProperty("status");
    expect(inserted).not.toHaveProperty("consent_at");
  });

  it("maps the row to a stored account", async () => {
    const { client } = fakeClient({ data: row, error: null });
    await expect(new SupabaseProfileWriter(client).insert("u2", input)).resolves.toEqual({
      id: "u2",
      name: "Nguyen Van An",
      email: "s3999001@rmit.edu.vn",
      role: "member",
      status: "active",
      semester: "2026C",
      createdAt: "2026-12-02 03:04:05.123456+00",
    });
  });

  it("throws EmailTakenError on a unique violation", async () => {
    const { client } = fakeClient({ data: null, error: { message: "duplicate", code: "23505" } });
    await expect(new SupabaseProfileWriter(client).insert("u2", input)).rejects.toBeInstanceOf(
      EmailTakenError,
    );
  });

  it("throws a plain error for anything else", async () => {
    const { client } = fakeClient({ data: null, error: { message: "timeout", code: "57014" } });
    await expect(new SupabaseProfileWriter(client).insert("u2", input)).rejects.toThrow(
      "profiles insert failed: timeout",
    );
  });
});

describe("SupabaseProfileWriter.deactivate", () => {
  it("calls deactivate_account with the person and the acting Admin", async () => {
    const { client, calls } = fakeClient({ data: "deactivated", error: null });
    await expect(new SupabaseProfileWriter(client).deactivate("u2", "admin-1")).resolves.toBe(
      "deactivated",
    );
    expect(calls).toEqual([
      { method: "rpc", args: ["deactivate_account", { p_user_id: "u2", p_actor_id: "admin-1" }] },
    ]);
  });

  it.each(["already_deactivated", "own_account", "not_admin", "not_found"])(
    "passes the answer %s through for the service to judge",
    async (outcome) => {
      const { client } = fakeClient({ data: outcome, error: null });
      await expect(new SupabaseProfileWriter(client).deactivate("u2", "admin-1")).resolves.toBe(
        outcome,
      );
    },
  );

  it("throws on an answer it does not know, never guessing", async () => {
    const { client } = fakeClient({ data: "banned", error: null });
    await expect(new SupabaseProfileWriter(client).deactivate("u2", "admin-1")).rejects.toThrow(
      "deactivate_account gave an unknown answer",
    );
  });

  it("throws when the call fails", async () => {
    const { client } = fakeClient({ data: null, error: { message: "timeout", code: "57014" } });
    await expect(new SupabaseProfileWriter(client).deactivate("u2", "admin-1")).rejects.toThrow(
      "deactivate_account failed: timeout",
    );
  });
});

describe("SupabaseProfileWriter.changeRole", () => {
  it("calls change_account_role with the person, the role and the acting Admin", async () => {
    const { client, calls } = fakeClient({ data: "changed", error: null });
    await expect(
      new SupabaseProfileWriter(client).changeRole("u2", "ebmb", "admin-1"),
    ).resolves.toBe("changed");
    expect(calls).toContainEqual({
      method: "rpc",
      args: ["change_account_role", { p_user_id: "u2", p_role: "ebmb", p_actor_id: "admin-1" }],
    });
  });

  it("fails on an answer it does not know, and when the database fails", async () => {
    const change = (answer: Parameters<typeof fakeClient>[0]) =>
      new SupabaseProfileWriter(fakeClient(answer).client).changeRole("u2", "ebmb", "admin-1");
    await expect(change({ data: "maybe", error: null })).rejects.toThrow("unknown answer");
    await expect(change({ data: null, error: { message: "down" } })).rejects.toThrow("down");
  });
});

describe("SupabaseProfileWriter.reactivate", () => {
  // update().eq().eq() is awaited itself, so this fake answers at the second eq.
  function updateClient(answer: Answer) {
    const calls: unknown[][] = [];
    const client = {
      from: (table: string) => ({
        update: (values: unknown) => ({
          eq: (...first: unknown[]) => ({
            eq: async (...second: unknown[]) => {
              calls.push([table, values, first, second]);
              return answer;
            },
          }),
        }),
      }),
    };
    return { client: () => client as unknown as SupabaseClient<Database>, calls };
  }

  it("sets only the status, and only on that person's deactivated profile", async () => {
    const { client, calls } = updateClient({ data: null, error: null });
    await new SupabaseProfileWriter(client).reactivate("u2");
    expect(calls).toEqual([
      ["profiles", { status: "active" }, ["user_id", "u2"], ["status", "deactivated"]],
    ]);
  });

  it("throws when the update fails", async () => {
    const { client } = updateClient({ data: null, error: { message: "timeout" } });
    await expect(new SupabaseProfileWriter(client).reactivate("u2")).rejects.toThrow(
      "profiles reactivate failed: timeout",
    );
  });
});
