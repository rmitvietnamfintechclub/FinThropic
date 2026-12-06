import { describe, expect, it } from "vitest";
import { MemoryRateLimitStore } from "./rateLimitStore";
import { withErrorHandler } from "./withErrorHandler";
import { clientIp, createWithRateLimit, type RateLimitRule } from "./withRateLimit";

function fakeClock() {
  let now = 1_000_000;
  return { now: () => now, advance: (ms: number) => (now += ms) };
}

function setup() {
  const clock = fakeClock();
  return { clock, withRateLimit: createWithRateLimit(new MemoryRateLimitStore(clock.now)) };
}

const context = { requestId: "r1" };

function post(body: unknown, ip = "1.2.3.4") {
  return new Request("http://localhost/api/auth/sign-in", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });
}

// Counts how often it ran, and answers with the status it is given.
function countingHandler(status = 401) {
  const calls = { count: 0 };
  const handler = async () => {
    calls.count += 1;
    return Response.json({ ok: status < 400 }, { status });
  };
  return { handler, calls };
}

const byIp: RateLimitRule = { name: "ip", limit: 2, windowSeconds: 60, key: clientIp };

describe("withRateLimit", () => {
  it("lets attempts through up to the limit, then answers 429 with Retry-After and the request id", async () => {
    const { withRateLimit } = setup();
    const { handler, calls } = countingHandler();
    const route = withRateLimit([byIp], handler);
    expect((await route(post({}), context)).status).toBe(401);
    expect((await route(post({}), context)).status).toBe(401);

    const refused = await route(post({}), context);
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("60");
    await expect(refused.json()).resolves.toEqual({ error: "rate_limited", requestId: "r1" });
    expect(calls.count).toBe(2);
  });

  it("keeps the request id header when wrapped in withErrorHandler", async () => {
    const { withRateLimit } = setup();
    const route = withErrorHandler(
      withRateLimit([{ ...byIp, limit: 1 }], countingHandler().handler),
    );
    await route(post({}));
    const refused = await route(post({}));
    expect(refused.status).toBe(429);
    expect(refused.headers.get("x-request-id")).toBeTruthy();
    expect(refused.headers.get("retry-after")).toBe("60");
  });

  it("counts each key on its own", async () => {
    const { withRateLimit } = setup();
    const route = withRateLimit([{ ...byIp, limit: 1 }], countingHandler().handler);
    expect((await route(post({}, "1.1.1.1"), context)).status).toBe(401);
    expect((await route(post({}, "2.2.2.2"), context)).status).toBe(401);
    expect((await route(post({}, "1.1.1.1"), context)).status).toBe(429);
  });

  it("lets a rule read the body from a clone, and the handler still reads the original", async () => {
    const { withRateLimit } = setup();
    const byEmail: RateLimitRule = {
      name: "email",
      limit: 1,
      windowSeconds: 60,
      key: async (request) => {
        const body: unknown = await request
          .clone()
          .json()
          .catch(() => null);
        const email = (body as { email?: unknown } | null)?.email;
        return typeof email === "string" ? email : null;
      },
    };
    const seen: unknown[] = [];
    const route = withRateLimit([byEmail], async (request) => {
      seen.push(await request.json());
      return new Response(null, { status: 401 });
    });
    await route(post({ email: "a@b.c" }), context);
    expect((await route(post({ email: "a@b.c" }), context)).status).toBe(429);
    expect((await route(post({ email: "x@y.z" }), context)).status).toBe(401);
    expect(seen).toEqual([{ email: "a@b.c" }, { email: "x@y.z" }]);
  });

  it("skips a rule whose key is null", async () => {
    const { withRateLimit } = setup();
    const never: RateLimitRule = { name: "never", limit: 1, windowSeconds: 60, key: () => null };
    const { handler, calls } = countingHandler();
    const route = withRateLimit([never], handler);
    await route(post({}), context);
    await route(post({}), context);
    expect(calls.count).toBe(2);
  });

  it("refuses when any rule is full, and the refused attempt uses up no other rule", async () => {
    const { withRateLimit } = setup();
    const tight: RateLimitRule = { name: "tight", limit: 1, windowSeconds: 60, key: () => "same" };
    const route = withRateLimit([tight, { ...byIp, limit: 2 }], countingHandler().handler);
    const ipOnly = withRateLimit([{ ...byIp, limit: 2 }], countingHandler().handler);
    await route(post({}), context);
    expect((await route(post({}), context)).status).toBe(429);
    // Both routes share the store and the "ip" counter. ip has used one of its two, because
    // "tight" refused the second attempt before ip counted it, so exactly one more fits.
    expect((await ipOnly(post({}), context)).status).toBe(401);
    expect((await ipOnly(post({}), context)).status).toBe(429);
  });

  it("gives the attempt back when refundWhen matches, such as a successful sign-in", async () => {
    const { withRateLimit } = setup();
    const ok = withRateLimit([{ ...byIp, limit: 1 }], countingHandler(200).handler, {
      refundWhen: (response) => response.ok,
    });
    expect((await ok(post({}), context)).status).toBe(200);
    expect((await ok(post({}), context)).status).toBe(200);
    expect((await ok(post({}), context)).status).toBe(200);
  });

  it("keeps a failed attempt counted even with refundWhen", async () => {
    const { withRateLimit } = setup();
    const route = withRateLimit([{ ...byIp, limit: 1 }], countingHandler(401).handler, {
      refundWhen: (response) => response.ok,
    });
    await route(post({}), context);
    expect((await route(post({}), context)).status).toBe(429);
  });

  it("keeps the attempt counted when the handler throws", async () => {
    const { withRateLimit } = setup();
    const route = withRateLimit(
      [{ ...byIp, limit: 1 }],
      async () => {
        throw new Error("Auth is down");
      },
      { refundWhen: () => true },
    );
    await expect(route(post({}), context)).rejects.toThrow("Auth is down");
    expect((await route(post({}), context)).status).toBe(429);
  });

  it("allows again after the window", async () => {
    const { withRateLimit, clock } = setup();
    const route = withRateLimit([{ ...byIp, limit: 1 }], countingHandler().handler);
    await route(post({}), context);
    clock.advance(60_000);
    expect((await route(post({}), context)).status).toBe(401);
  });

  it("refuses a rule that would block or allow everything, when the route is built", () => {
    const { withRateLimit } = setup();
    const { handler } = countingHandler();
    expect(() => withRateLimit([], handler)).toThrow();
    expect(() => withRateLimit([{ ...byIp, limit: 0 }], handler)).toThrow();
    expect(() => withRateLimit([{ ...byIp, limit: 1.5 }], handler)).toThrow();
    expect(() => withRateLimit([{ ...byIp, windowSeconds: 0 }], handler)).toThrow();
    expect(() => withRateLimit([{ ...byIp, windowSeconds: Number.NaN }], handler)).toThrow();
    expect(() => withRateLimit([byIp, byIp], handler)).toThrow();
  });
});

describe("clientIp", () => {
  const withHeaders = (headers: Record<string, string>) =>
    new Request("http://localhost/", { headers });

  it("takes the first address of x-forwarded-for", () => {
    expect(clientIp(withHeaders({ "x-forwarded-for": " 1.2.3.4 , 10.0.0.1" }))).toBe("1.2.3.4");
  });

  it("falls back to x-real-ip, then to one shared key", () => {
    expect(clientIp(withHeaders({ "x-real-ip": "5.6.7.8" }))).toBe("5.6.7.8");
    expect(clientIp(withHeaders({}))).toBe("unknown");
    expect(clientIp(withHeaders({ "x-forwarded-for": "" }))).toBe("unknown");
  });
});
