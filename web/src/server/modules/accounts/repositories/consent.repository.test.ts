import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/server/config/database.types";
import { SupabaseConsentRepository } from "./consent.repository";

type Answer = { data: unknown; error: { message: string } | null };

// A fake client whose rpc records its call and returns the answer the test gives it.
function fakeClient(answer: Answer) {
  const calls: unknown[][] = [];
  const client = {
    rpc: async (...args: unknown[]) => (calls.push(["rpc", ...args]), answer),
  };
  return { client: () => client as unknown as SupabaseClient<Database>, calls };
}

const at = "2026-12-09T06:50:35.123Z";

describe("SupabaseConsentRepository.recordFirst", () => {
  it("calls record_consent with the session's user id and the time, and returns the kept time", async () => {
    const { client, calls } = fakeClient({ data: at, error: null });
    await expect(new SupabaseConsentRepository(client).recordFirst("u1", at)).resolves.toBe(at);
    expect(calls).toEqual([["rpc", "record_consent", { p_user_id: "u1", p_at: at }]]);
  });

  it("returns null when there is no such profile", async () => {
    const { client } = fakeClient({ data: null, error: null });
    await expect(new SupabaseConsentRepository(client).recordFirst("u1", at)).resolves.toBeNull();
  });

  it("throws when the call fails", async () => {
    const { client } = fakeClient({ data: null, error: { message: "timeout" } });
    await expect(new SupabaseConsentRepository(client).recordFirst("u1", at)).rejects.toThrow(
      "record_consent failed: timeout",
    );
  });
});
