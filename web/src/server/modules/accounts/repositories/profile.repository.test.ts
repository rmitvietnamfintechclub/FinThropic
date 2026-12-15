import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/server/config/database.types";
import { SupabaseProfileRepository } from "./profile.repository";

type Answer = { data: unknown; error: { message: string } | null };

// A fake client: every query method records its call and returns the same builder,
// and maybeSingle ends the chain with the answer the test gives it.
function fakeFactory(answer: Answer) {
  const tokens: string[] = [];
  const calls: { method: string; args: unknown[] }[] = [];
  const factory = (accessToken: string) => {
    tokens.push(accessToken);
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
    return builder as unknown as SupabaseClient<Database>;
  };
  return { factory, tokens, calls };
}

const row = { user_id: "u1", role: "member", status: "active", consent_at: null };

describe("SupabaseProfileRepository.findOwn", () => {
  it("reads the caller's own row with the caller's token", async () => {
    const { factory, tokens, calls } = fakeFactory({ data: row, error: null });
    await new SupabaseProfileRepository(factory).findOwn("tok", "u1");
    expect(tokens).toEqual(["tok"]);
    expect(calls).toEqual([
      { method: "from", args: ["profiles"] },
      { method: "select", args: ["user_id, role, status, consent_at"] },
      { method: "eq", args: ["user_id", "u1"] },
      { method: "maybeSingle", args: [] },
    ]);
  });

  it("maps the row to a stored profile", async () => {
    const { factory } = fakeFactory({ data: row, error: null });
    await expect(new SupabaseProfileRepository(factory).findOwn("tok", "u1")).resolves.toEqual({
      userId: "u1",
      role: "member",
      status: "active",
      consentAt: null,
    });
  });

  it("passes on when the person accepted the privacy notice (#108)", async () => {
    const consentAt = "2026-12-09T06:50:35.123+00:00";
    const { factory } = fakeFactory({ data: { ...row, consent_at: consentAt }, error: null });
    await expect(
      new SupabaseProfileRepository(factory).findOwn("tok", "u1"),
    ).resolves.toMatchObject({ consentAt });
  });

  it("returns null when the person has no profile", async () => {
    const { factory } = fakeFactory({ data: null, error: null });
    await expect(new SupabaseProfileRepository(factory).findOwn("tok", "u1")).resolves.toBeNull();
  });

  it("throws when the database answers with an error", async () => {
    const { factory } = fakeFactory({ data: null, error: { message: "timeout" } });
    await expect(new SupabaseProfileRepository(factory).findOwn("tok", "u1")).rejects.toThrow(
      "profiles read failed: timeout",
    );
  });
});
