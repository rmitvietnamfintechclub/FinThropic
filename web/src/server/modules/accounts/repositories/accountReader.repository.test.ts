import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/server/config/database.types";
import { SupabaseAccountReader } from "./accountReader.repository";

type Answer = { data: unknown; error: { message: string } | null };

// A fake client: every query method records its call and returns the same builder,
// and maybeSingle ends the chain with the answer the test gives it.
function fakeClient(answer: Answer) {
  const calls: { method: string; args: unknown[] }[] = [];
  const builder = {
    from: (...args: unknown[]) => record("from", args),
    select: (...args: unknown[]) => record("select", args),
    eq: (...args: unknown[]) => record("eq", args),
    maybeSingle: async () => {
      calls.push({ method: "maybeSingle", args: [] });
      return answer;
    },
  };
  function record(method: string, args: unknown[]) {
    calls.push({ method, args });
    return builder;
  }
  return { client: () => builder as unknown as SupabaseClient<Database>, calls };
}

const row = {
  user_id: "u2",
  name: "Nguyen Van An",
  email: "s3999001@rmit.edu.vn",
  role: "member",
  status: "active",
  semester: "2026C",
  created_at: "2026-12-02 03:04:05.123456+00",
};

describe("SupabaseAccountReader.findById", () => {
  it("reads one profile by its user id", async () => {
    const { client, calls } = fakeClient({ data: row, error: null });
    await new SupabaseAccountReader(client).findById("u2");
    expect(calls).toEqual([
      { method: "from", args: ["profiles"] },
      { method: "select", args: ["user_id, name, email, role, status, semester, created_at"] },
      { method: "eq", args: ["user_id", "u2"] },
      { method: "maybeSingle", args: [] },
    ]);
  });

  it("maps the row to a stored account", async () => {
    const { client } = fakeClient({ data: row, error: null });
    await expect(new SupabaseAccountReader(client).findById("u2")).resolves.toEqual({
      id: "u2",
      name: "Nguyen Van An",
      email: "s3999001@rmit.edu.vn",
      role: "member",
      status: "active",
      semester: "2026C",
      createdAt: "2026-12-02 03:04:05.123456+00",
    });
  });

  it("returns null when there is no such profile", async () => {
    const { client } = fakeClient({ data: null, error: null });
    await expect(new SupabaseAccountReader(client).findById("u2")).resolves.toBeNull();
  });

  it("throws when the read fails", async () => {
    const { client } = fakeClient({ data: null, error: { message: "timeout" } });
    await expect(new SupabaseAccountReader(client).findById("u2")).rejects.toThrow(
      "profiles read failed: timeout",
    );
  });
});

describe("SupabaseAccountReader.findExisting (#497)", () => {
  it("asks for 100 emails at a time and joins the answers", async () => {
    const asked: string[][] = [];
    const client = {
      from: () => ({
        select: () => ({
          in: async (_column: string, emails: string[]) => {
            asked.push(emails);
            return { data: [{ email: emails[0] }], error: null };
          },
        }),
      }),
    } as unknown as SupabaseClient<Database>;
    const emails = Array.from({ length: 101 }, (_, n) => `s${n}@rmit.edu.vn`);
    const found = await new SupabaseAccountReader(() => client).findExisting(emails);
    expect(asked.map((chunk) => chunk.length)).toEqual([100, 1]);
    expect([...found]).toEqual(["s0@rmit.edu.vn", "s100@rmit.edu.vn"]);
  });
});
