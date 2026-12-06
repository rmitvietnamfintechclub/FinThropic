import "server-only";

// Counts attempts per key over a sliding window, in this server's memory. Owner: Backend 1 (#107).
// Each key keeps the times of its recent attempts. An attempt is allowed while fewer than `limit` of
// them are younger than the window. Memory only: each server instance counts on its own, and a
// deploy or restart forgets everything. PBI-025 can swap in a shared store behind the same interface.

/** One limit to check: at most `limit` attempts for `key` in any `windowMs` span. */
export interface RateLimitCheck {
  key: string;
  limit: number;
  windowMs: number;
}

export type RateLimitResult =
  /** `undo` gives the attempt back, for example after a successful sign-in. */
  | { allowed: true; undo: () => void }
  /** Whole seconds until another attempt would be allowed, for the Retry-After header. */
  | { allowed: false; retryAfterSeconds: number };

export interface RateLimitStore {
  /**
   * Checks every limit first and counts the attempt against all of them only if all allow it, so a
   * refused attempt counts nowhere. Synchronous on purpose: no other request can run between the
   * check and the count, so parallel attempts cannot slip past the limit together.
   */
  consume(checks: readonly RateLimitCheck[]): RateLimitResult;
}

interface Entry {
  windowMs: number;
  /** Attempt times in milliseconds, oldest first. */
  times: number[];
}

const DEFAULT_MAX_KEYS = 10_000;

export class MemoryRateLimitStore implements RateLimitStore {
  // A Map remembers insertion order. Every write deletes and re-inserts its key, so the first key is
  // always the one used longest ago: that is the one dropped when the map is full.
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly now: () => number = Date.now,
    /** Bounds memory, so someone sending endless new emails cannot grow the map forever. */
    private readonly maxKeys = DEFAULT_MAX_KEYS,
  ) {}

  consume(checks: readonly RateLimitCheck[]): RateLimitResult {
    const now = this.now();
    let waitMs = 0;
    const recent = checks.map((check) => {
      const times = this.recentTimes(check, now);
      if (times.length >= check.limit) {
        // Once the oldest attempts that put this key at the limit leave the window, one more fits.
        const oldestCounting = times[times.length - check.limit] ?? now;
        waitMs = Math.max(waitMs, oldestCounting + check.windowMs - now);
      }
      return { check, times };
    });

    if (waitMs > 0)
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(waitMs / 1000)) };

    for (const { check, times } of recent) {
      this.write(check.key, { windowMs: check.windowMs, times: [...times, now] });
    }
    this.trim(now);

    return {
      allowed: true,
      undo: () => {
        for (const check of checks) this.remove(check.key, now);
      },
    };
  }

  /** How many keys are stored. For tests. */
  get size(): number {
    return this.entries.size;
  }

  private recentTimes(check: RateLimitCheck, now: number): number[] {
    const times = this.entries.get(check.key)?.times ?? [];
    return times.filter((time) => time > now - check.windowMs);
  }

  private write(key: string, entry: Entry) {
    this.entries.delete(key);
    this.entries.set(key, entry);
  }

  /** Removes one attempt made at `time`; the attempt being undone, never a newer one. */
  private remove(key: string, time: number) {
    const entry = this.entries.get(key);
    if (!entry) return;
    const index = entry.times.indexOf(time);
    if (index !== -1) entry.times.splice(index, 1);
    if (entry.times.length === 0) this.entries.delete(key);
  }

  private trim(now: number) {
    if (this.entries.size <= this.maxKeys) return;
    // First drop keys whose attempts have all left their window: forgetting them changes nothing.
    for (const [key, entry] of this.entries) {
      if (entry.times.every((time) => time <= now - entry.windowMs)) this.entries.delete(key);
    }
    // Still full: drop the keys used longest ago.
    for (const key of this.entries.keys()) {
      if (this.entries.size <= this.maxKeys) break;
      this.entries.delete(key);
    }
  }
}
