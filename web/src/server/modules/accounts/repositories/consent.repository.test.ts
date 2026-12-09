import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/server/config/database.types";
import { SupabaseConsentRepository } from "./consent.repository";

type Answer = { data: unknown; error: { message: string } | null };

// A fake client: every query method records its call and returns the same builder, and maybeSingle
// ends the chain with the answer the test gives it.
function fakeClient(answer: Answer) {
  const calls: unknown[][] = [];
  const builder: Record<string, unknown> = {
    maybeSingle: async () => {
      calls.push(["maybeSingle"]);
      return answer;
    },
  };
  for (const name of ["from", "update", "select", "eq", "is"]) {
    builder[name] = (...args: unknown[]) => {
      calls.push([name, ...args]);
      return builder;
    };
  }
  return { client: () => builder as unknown as SupabaseClient<Database>, calls };
}

const at = "2026-12-09T06:50:35.123Z";

describe("SupabaseConsentRepository.saveFirst", () => {
  it("writes the time only on the person's row, and only while no time is saved", async () => {
    const { client, calls } = fakeClient({ data: { consent_at: at }, error: null });
    await expect(new SupabaseConsentRepository(client).saveFirst("u1", at)).resolves.toBe(at);
    expect(calls).toEqual([
      ["from", "profiles"],
      ["update", { consent_at: at }],
      ["eq", "user_id", "u1"],
      ["is", "consent_at", null],
      ["select", "consent_at"],
      ["maybeSingle"],
    ]);
  });

  it("returns null when no row matched: a time was already saved", async () => {
    const { client } = fakeClient({ data: null, error: null });
    await expect(new SupabaseConsentRepository(client).saveFirst("u1", at)).resolves.toBeNull();
  });

  it("throws when the update fails", async () => {
    const { client } = fakeClient({ data: null, error: { message: "timeout" } });
    await expect(new SupabaseConsentRepository(client).saveFirst("u1", at)).rejects.toThrow(
      "profiles consent update failed: timeout",
    );
  });
});

describe("SupabaseConsentRepository.find", () => {
  it("reads the person's saved time", async () => {
    const { client, calls } = fakeClient({ data: { consent_at: at }, error: null });
    await expect(new SupabaseConsentRepository(client).find("u1")).resolves.toBe(at);
    expect(calls).toEqual([
      ["from", "profiles"],
      ["select", "consent_at"],
      ["eq", "user_id", "u1"],
      ["maybeSingle"],
    ]);
  });

  it("returns null without a profile", async () => {
    const { client } = fakeClient({ data: null, error: null });
    await expect(new SupabaseConsentRepository(client).find("u1")).resolves.toBeNull();
  });

  it("throws when the read fails", async () => {
    const { client } = fakeClient({ data: null, error: { message: "timeout" } });
    await expect(new SupabaseConsentRepository(client).find("u1")).rejects.toThrow(
      "profiles consent read failed: timeout",
    );
  });
});
