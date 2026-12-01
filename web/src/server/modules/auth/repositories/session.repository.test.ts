import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/server/config/database.types";
import { SupabaseSessionRepository } from "./session.repository";

type Answer = {
  data: { user: { id: string } | null };
  error: { message: string; status?: number } | null;
};

// A fake client whose auth.getUser records the token and answers with what the test gives it.
function fakeClient(answer: Answer) {
  const tokens: string[] = [];
  const client = {
    auth: {
      getUser: async (token: string) => {
        tokens.push(token);
        return answer;
      },
    },
  } as unknown as SupabaseClient<Database>;
  return { client: () => client, tokens };
}

describe("SupabaseSessionRepository.verifyAccessToken", () => {
  it("asks Supabase Auth about the given token and returns the user id", async () => {
    const { client, tokens } = fakeClient({ data: { user: { id: "u1" } }, error: null });
    await expect(new SupabaseSessionRepository(client).verifyAccessToken("tok")).resolves.toBe(
      "u1",
    );
    expect(tokens).toEqual(["tok"]);
  });

  it("returns null when Auth refuses the token (expired, revoked or forged)", async () => {
    const { client } = fakeClient({
      data: { user: null },
      error: { message: "invalid JWT", status: 403 },
    });
    await expect(
      new SupabaseSessionRepository(client).verifyAccessToken("tok"),
    ).resolves.toBeNull();
  });

  it("throws when Auth itself fails, so an outage is not reported as signed out", async () => {
    const { client } = fakeClient({
      data: { user: null },
      error: { message: "fetch failed", status: 0 },
    });
    await expect(new SupabaseSessionRepository(client).verifyAccessToken("tok")).rejects.toThrow(
      "auth.getUser failed: fetch failed",
    );
  });
});
