import { afterEach, expect, it, vi } from "vitest";
import { translateQuestion } from "./translate";

const config = vi.hoisted(() => vi.fn());
vi.mock("@/server/config/env", () => ({ getEnv: config }));
afterEach(() => vi.unstubAllGlobals());
it("translates club terms locally without sending the question anywhere by default", async () => {
  config.mockReturnValue({});
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  expect(await translateQuestion("Ngân sách sự kiện")).toBe("budget event Ngân sách sự kiện");
  expect(fetch).not.toHaveBeenCalled();
});
it("sends only the current question to the configured translator and falls back on invalid output", async () => {
  config.mockReturnValue({ OPUS_MT_URL: "https://example.test", OPUS_MT_TOKEN: "fake" });
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json([{ translation_text: "event" }]))
    .mockResolvedValueOnce(Response.json([]));
  vi.stubGlobal("fetch", fetch);
  expect(await translateQuestion("sự kiện")).toBe("event");
  expect(fetch).toHaveBeenCalledWith(
    "https://example.test",
    expect.objectContaining({ redirect: "error", body: JSON.stringify({ inputs: "sự kiện" }) }),
  );
  expect(await translateQuestion("su kien")).toBe("event su kien");
});
