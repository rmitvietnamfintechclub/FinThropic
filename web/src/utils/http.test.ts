import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { HttpError, getJson } from "./http";

afterEach(() => vi.unstubAllGlobals());

describe("getJson", () => {
  it("keeps the request id of a failed request", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 500, headers: { "x-request-id": "req-7" } })),
    );
    const failure = await getJson("/api/x", z.object({})).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(HttpError);
    expect((failure as HttpError).requestId).toBe("req-7");
  });

  it.each([
    ['{"error":"password_refused"}', "password_refused"],
    ['{"error":{"code":1}}', undefined],
    ["{}", undefined],
    ["null", undefined],
    ["<html>Bad Request</html>", undefined],
  ])("keeps the error code of the body %s", async (body, code) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(body, { status: 400 })),
    );
    const failure = await getJson("/api/x", z.object({})).catch((error: unknown) => error);
    expect((failure as HttpError).code).toBe(code);
  });
});

describe("getJson and a 503", () => {
  const unavailable = (body: string) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(body, { status: 503 })),
    );

  it.each(["<html>Service Unavailable</html>", ""])(
    "never reports success for an action, whatever the body: %j",
    async (body) => {
      unavailable(body);
      await expect(getJson("/api/x", z.null(), { method: "POST" })).rejects.toBeInstanceOf(
        HttpError,
      );
    },
  );

  it("reads the body when the caller asks, as the health check does", async () => {
    unavailable('{"status":"degraded"}');
    await expect(
      getJson("/api/health", z.object({ status: z.string() }), undefined, { bodyOn503: true }),
    ).resolves.toEqual({ status: "degraded" });
  });
});
