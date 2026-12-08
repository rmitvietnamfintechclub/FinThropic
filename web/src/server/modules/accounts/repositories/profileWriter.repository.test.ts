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
