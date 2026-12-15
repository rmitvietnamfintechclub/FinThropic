import { createClient, type SupabaseClient } from "@supabase/supabase-js";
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

  it.each([401, 403])(
    "returns null when Auth refuses the token with %i (expired, revoked or forged)",
    async (status) => {
      const { client } = fakeClient({
        data: { user: null },
        error: { message: "refused", status },
      });
      await expect(
        new SupabaseSessionRepository(client).verifyAccessToken("tok"),
      ).resolves.toBeNull();
    },
  );

  it("returns null when the token's session has ended (#106 deactivation, #238 password reset)", async () => {
    // The real supabase-js client against a fake Auth that answers as Auth does for a session that
    // was signed out everywhere: 403 session_not_found. supabase-js reports it as
    // AuthSessionMissingError with status 400, so a check on the status alone would miss it.
    const fetch = async () =>
      Response.json(
        {
          code: "session_not_found",
          message: "Session from session_id claim in JWT does not exist",
        },
        { status: 403, headers: { "x-supabase-api-version": "2024-01-01" } },
      );
    const client = createClient<Database>("http://auth.test", "publishable-key", {
      global: { fetch },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    await expect(
      new SupabaseSessionRepository(() => client).verifyAccessToken("tok"),
    ).resolves.toBeNull();
  });

  it.each([
    ["an outage", 0, "fetch failed"],
    ["a rate limit", 429, "too many requests"],
    ["another client error", 400, "bad request"],
  ])("throws on %s, so it is not reported as signed out", async (_what, status, message) => {
    const { client } = fakeClient({ data: { user: null }, error: { message, status } });
    await expect(new SupabaseSessionRepository(client).verifyAccessToken("tok")).rejects.toThrow(
      `auth.getUser failed: ${message}`,
    );
  });
});
