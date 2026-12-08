import { describe, expect, it } from "vitest";
import { MemoryRateLimitStore, type RateLimitCheck } from "./rateLimitStore";

// A clock the test moves by hand, so no test waits for real time to pass.
function fakeClock(start = 1_000_000) {
  let now = start;
  return { now: () => now, advance: (ms: number) => (now += ms) };
}

const pair: RateLimitCheck = { key: "pair:1.2.3.4:a@b.c", limit: 2, windowMs: 60_000 };
const ip: RateLimitCheck = { key: "ip:1.2.3.4", limit: 3, windowMs: 60_000 };

describe("MemoryRateLimitStore", () => {
  it("allows attempts up to the limit, then refuses", () => {
    const store = new MemoryRateLimitStore(fakeClock().now);
    expect(store.consume([pair]).allowed).toBe(true);
    expect(store.consume([pair]).allowed).toBe(true);
    expect(store.consume([pair])).toEqual({ allowed: false, retryAfterSeconds: 60 });
  });

  it("allows again once the oldest attempt leaves the window (sliding, not fixed)", () => {
    const clock = fakeClock();
    const store = new MemoryRateLimitStore(clock.now);
    store.consume([pair]);
    clock.advance(20_000);
    store.consume([pair]);
    clock.advance(30_000);
    // The first attempt leaves the window in 10 s, the second in 30 s.
    expect(store.consume([pair])).toEqual({ allowed: false, retryAfterSeconds: 10 });
    clock.advance(10_000);
    expect(store.consume([pair]).allowed).toBe(true);
    expect(store.consume([pair])).toEqual({ allowed: false, retryAfterSeconds: 20 });
  });

  it("rounds the wait up to whole seconds, never 0", () => {
    const clock = fakeClock();
    const store = new MemoryRateLimitStore(clock.now);
    store.consume([{ ...pair, limit: 1 }]);
    clock.advance(59_999);
    expect(store.consume([{ ...pair, limit: 1 }])).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
  });

  it("does not count a refused attempt, so retrying does not push the wait further", () => {
    const clock = fakeClock();
    const store = new MemoryRateLimitStore(clock.now);
    store.consume([pair]);
    store.consume([pair]);
    for (let i = 0; i < 5; i += 1) store.consume([pair]);
    clock.advance(60_000);
    expect(store.consume([pair]).allowed).toBe(true);
  });

  it("counts against no limit when any limit refuses", () => {
    const store = new MemoryRateLimitStore(fakeClock().now);
    store.consume([pair]);
    store.consume([pair]);
    // pair is full, so this attempt must not use up one of ip's three.
    expect(store.consume([pair, ip]).allowed).toBe(false);
    expect(store.consume([ip]).allowed).toBe(true);
    expect(store.consume([ip]).allowed).toBe(true);
    expect(store.consume([ip]).allowed).toBe(true);
    expect(store.consume([ip]).allowed).toBe(false);
  });

  it("waits for the slowest limit when several refuse", () => {
    const clock = fakeClock();
    const store = new MemoryRateLimitStore(clock.now);
    const long = { key: "long", limit: 1, windowMs: 600_000 };
    const short = { key: "short", limit: 1, windowMs: 60_000 };
    store.consume([long, short]);
    expect(store.consume([long, short])).toEqual({ allowed: false, retryAfterSeconds: 600 });
  });

  it("undo gives the attempt back to every limit it counted against", () => {
    const store = new MemoryRateLimitStore(fakeClock().now);
    store.consume([pair, ip]);
    const second = store.consume([pair, ip]);
    if (!second.allowed) throw new Error("expected the second attempt to be allowed");
    second.undo();
    expect(store.consume([pair, ip]).allowed).toBe(true);
    expect(store.consume([pair]).allowed).toBe(false);
  });

  it("undo removes only its own attempt, and doing it twice changes nothing more", () => {
    const clock = fakeClock();
    const store = new MemoryRateLimitStore(clock.now);
    const first = store.consume([pair]);
    clock.advance(1_000);
    store.consume([pair]);
    if (!first.allowed) throw new Error("expected the first attempt to be allowed");
    first.undo();
    first.undo();
    expect(store.consume([pair]).allowed).toBe(true);
    expect(store.consume([pair]).allowed).toBe(false);
  });

  it("an empty list of limits always allows", () => {
    expect(new MemoryRateLimitStore(fakeClock().now).consume([]).allowed).toBe(true);
  });

  it("keeps at most maxKeys keys, dropping expired ones first, then the oldest used", () => {
    const clock = fakeClock();
    const store = new MemoryRateLimitStore(clock.now, 2);
    store.consume([{ key: "expired", limit: 5, windowMs: 1_000 }]);
    store.consume([{ key: "old", limit: 5, windowMs: 60_000 }]);
    clock.advance(2_000);
    store.consume([{ key: "new", limit: 5, windowMs: 60_000 }]);
    // Three keys over a limit of two: "expired" goes first, and "old" stays.
    expect(store.size).toBe(2);
    // Using "old" again moves it to the back; its two attempts prove it was kept.
    store.consume([{ key: "old", limit: 5, windowMs: 60_000 }]);
    expect(store.consume([{ key: "old", limit: 2, windowMs: 60_000 }]).allowed).toBe(false);

    // Nothing expired now: the key used longest ago ("new", since "old" was just used) is dropped.
    store.consume([{ key: "newest", limit: 5, windowMs: 60_000 }]);
    expect(store.size).toBe(2);
    expect(store.consume([{ key: "new", limit: 1, windowMs: 60_000 }]).allowed).toBe(true);
  });
});
