import { afterEach, describe, expect, it, vi } from "vitest";
import { SupabaseHealthRepository } from "./health.repository";

vi.mock("@/server/config/env", () => ({
  getEnv: () => ({
    NEXT_PUBLIC_SUPABASE_URL: "http://db.test",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
  }),
}));

const ping = (fetchMock: typeof fetch) => {
  vi.stubGlobal("fetch", vi.fn(fetchMock));
  return new SupabaseHealthRepository().pingDatabase();
};

afterEach(() => vi.unstubAllGlobals());

describe("SupabaseHealthRepository.pingDatabase", () => {
  it("asks a table with the anon key, not the API root", async () => {
    await expect(ping(async () => Response.json([]))).resolves.toBe(true);
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe("http://db.test/rest/v1/profiles?select=user_id&limit=1");
    expect(init).toMatchObject({ headers: { apikey: "anon" } });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([401, 503])("is false when the database answers %s", async (status) => {
    await expect(ping(async () => new Response(null, { status }))).resolves.toBe(false);
  });

  it.each([
    ["the network fails", new TypeError("fetch failed")],
    ["it takes too long", new DOMException("timed out", "TimeoutError")],
  ])("is false when %s", async (_what, error) => {
    await expect(
      ping(async () => {
        throw error;
      }),
    ).resolves.toBe(false);
  });
});
