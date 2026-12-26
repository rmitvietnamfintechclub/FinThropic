import { StorageApiError, type SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/server/config/database.types";
import { SupabaseAvatarRepository } from "./avatar.repository";

type Answer = { data: unknown; error: Error | null };

// A fake client that records which token asked for what.
function repository(answer: Answer) {
  const calls: unknown[][] = [];
  const clientFor = (token: string) => {
    const step =
      (method: string) =>
      async (...args: unknown[]) => (calls.push([method, ...args]), answer);
    const from = (bucket: string) => {
      calls.push([`user:${token}`, bucket]);
      return {
        list: step("list"),
        download: step("download"),
        upload: step("upload"),
        remove: step("remove"),
      };
    };
    return { storage: { from } } as unknown as SupabaseClient<Database>;
  };
  return { avatars: new SupabaseAvatarRepository(clientFor), calls };
}

const failed: Answer = { data: null, error: new Error("timeout") };
const png = { type: "image/png" as const, bytes: new Uint8Array([1, 2, 3]) };

describe("SupabaseAvatarRepository", () => {
  it("looks up when the caller's own object was saved, with the caller's token", async () => {
    const { avatars, calls } = repository({
      data: [{ name: "u1", updated_at: "2026-12-25T03:00:00Z" }],
      error: null,
    });
    await expect(avatars.savedAt("tok", "u1")).resolves.toBe("2026-12-25T03:00:00Z");
    expect(calls).toEqual([
      ["user:tok", "avatars"],
      ["list", "", { search: "u1", limit: 1 }],
    ]);
  });

  it("answers null when there is no picture, or only one with a longer name", async () => {
    const none = repository({ data: [], error: null });
    await expect(none.avatars.savedAt("tok", "u1")).resolves.toBeNull();
    const other = repository({ data: [{ name: "u10", updated_at: "x" }], error: null });
    await expect(other.avatars.savedAt("tok", "u1")).resolves.toBeNull();
  });

  it("reads the bytes past Storage's cache, with a new nonce each time", async () => {
    const { avatars, calls } = repository({ data: new Blob([png.bytes]), error: null });
    await expect(avatars.read("tok", "u1")).resolves.toEqual(png.bytes);
    await avatars.read("tok", "u1");
    const nonces = calls
      .filter(([method]) => method === "download")
      .map(([, path, options]) => {
        expect(path).toBe("u1");
        return (options as { cacheNonce: string }).cacheNonce;
      });
    expect(new Set(nonces).size).toBe(2);
  });

  it("answers null when there is nothing to read", async () => {
    const missing = new StorageApiError("Object not found", 400, "404", "storage", "NoSuchKey");
    const { avatars } = repository({ data: null, error: missing });
    await expect(avatars.read("tok", "u1")).resolves.toBeNull();
  });

  it("saves over the picture before, under the user id", async () => {
    const { avatars, calls } = repository({ data: {}, error: null });
    await avatars.save("tok", "u1", png);
    expect(calls).toEqual([
      ["user:tok", "avatars"],
      ["upload", "u1", png.bytes, { contentType: "image/png", upsert: true }],
    ]);
  });

  it("removes only the caller's object", async () => {
    const { avatars, calls } = repository({ data: [], error: null });
    await avatars.remove("tok", "u1");
    expect(calls).toEqual([
      ["user:tok", "avatars"],
      ["remove", ["u1"]],
    ]);
  });

  it("throws when Storage answers with any other error", async () => {
    const { avatars } = repository(failed);
    await expect(avatars.savedAt("tok", "u1")).rejects.toThrow("avatar lookup failed: timeout");
    await expect(avatars.read("tok", "u1")).rejects.toThrow("avatar read failed: timeout");
    await expect(avatars.save("tok", "u1", png)).rejects.toThrow("avatar save failed: timeout");
    await expect(avatars.remove("tok", "u1")).rejects.toThrow("avatar removal failed: timeout");
  });
});
