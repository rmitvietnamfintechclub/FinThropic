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
});
