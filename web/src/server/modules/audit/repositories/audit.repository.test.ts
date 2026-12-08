import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/server/config/database.types";
import { SupabaseAuditRepository } from "./audit.repository";

// A fake client that records the table and row it was asked to insert.
function fakeClient(error: { message: string } | null = null) {
  const inserts: { table: string; row: unknown }[] = [];
  const client = {
    from: (table: string) => ({
      insert: async (row: unknown) => {
        inserts.push({ table, row });
        return { error };
      },
    }),
  } as unknown as SupabaseClient<Database>;
  return { client: () => client, inserts };
}

const event = {
  actorId: "admin-1",
  action: "account.create",
  target: "u2",
  metadata: { role: "member" },
} as const;

describe("SupabaseAuditRepository.insert", () => {
  it("writes one audit_logs row with the actor, action, target and metadata", async () => {
    const { client, inserts } = fakeClient();
    await new SupabaseAuditRepository(client).insert(event);
    expect(inserts).toEqual([
      {
        table: "audit_logs",
        row: {
          actor: "admin-1",
          action: "account.create",
          target: "u2",
          metadata: { role: "member" },
        },
      },
    ]);
  });

  it("writes empty metadata when none is given", async () => {
    const { client, inserts } = fakeClient();
    await new SupabaseAuditRepository(client).insert({ ...event, metadata: undefined });
    expect(inserts[0]?.row).toMatchObject({ metadata: {} });
  });

  it("throws when the write fails, so the caller can undo the action", async () => {
    const { client } = fakeClient({ message: "permission denied" });
    await expect(new SupabaseAuditRepository(client).insert(event)).rejects.toThrow(
      "audit_logs insert failed: permission denied",
    );
  });
});
