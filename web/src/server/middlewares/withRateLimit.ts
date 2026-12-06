import "server-only";
import { MemoryRateLimitStore, type RateLimitCheck, type RateLimitStore } from "./rateLimitStore";
import type { Handler } from "./withErrorHandler";

// Limits how often a caller may try a route, so nobody can guess passwords or spend the AI budget.
// Owner: Backend 1 (#107). It sits inside withErrorHandler: withErrorHandler(withRateLimit(rules, handler)).
// A refused attempt answers 429 rate_limited with Retry-After in seconds, never reaches the handler,
// and is not counted. The counts live in memory (see rateLimitStore.ts).

export interface RateLimitRule {
  /** Names the rule's counters, so two rules never share one. */
  name: string;
  /** Attempts allowed in any window. */
  limit: number;
  windowSeconds: number;
  /**
   * Who the attempt counts against, for example the caller's IP, or null to skip this rule for this
   * request. To read the body, read `request.clone()`: the handler still needs the original.
   */
  key: (request: Request) => string | null | Promise<string | null>;
}

export interface RateLimitOptions {
  /** Gives the attempt back when the response matches, for example a successful sign-in. */
  refundWhen?: (response: Response) => boolean;
}

function checkRule(rule: RateLimitRule) {
  // A limit of 0 or a window of NaN would silently block or allow everything. Fail at start-up instead.
  if (!rule.name || !Number.isInteger(rule.limit) || rule.limit < 1) {
    throw new Error(`Rate limit rule "${rule.name}" needs a name and a whole limit of 1 or more`);
  }
  if (!Number.isFinite(rule.windowSeconds) || rule.windowSeconds <= 0) {
    throw new Error(`Rate limit rule "${rule.name}" needs a window longer than 0 seconds`);
  }
}

/** Built from a store so tests can pass one with a fake clock; routes use `withRateLimit` below. */
export function createWithRateLimit(store: RateLimitStore) {
  return function withRateLimit(
    rules: readonly RateLimitRule[],
    handler: Handler,
    options: RateLimitOptions = {},
  ): Handler {
    if (rules.length === 0) throw new Error("withRateLimit needs at least one rule");
    const names = new Set(rules.map((rule) => rule.name));
    if (names.size !== rules.length) throw new Error("withRateLimit rule names must be different");
    rules.forEach(checkRule);

    return async (request, context) => {
      const checks: RateLimitCheck[] = [];
      for (const rule of rules) {
        const key = await rule.key(request);
        if (key === null) continue;
        checks.push({
          key: `${rule.name}:${key}`,
          limit: rule.limit,
          windowMs: rule.windowSeconds * 1000,
        });
      }

      const result = store.consume(checks);
      if (!result.allowed) {
        return Response.json(
          { error: "rate_limited", requestId: context.requestId },
          { status: 429, headers: { "Retry-After": String(result.retryAfterSeconds) } },
        );
      }

      // If the handler throws, the attempt stays counted: a failure is still an attempt.
      const response = await handler(request, context);
      if (options.refundWhen?.(response)) result.undo();
      return response;
    };
  };
}

export const withRateLimit = createWithRateLimit(new MemoryRateLimitStore());

/**
 * The caller's IP address, for a rule key. Vercel sets x-forwarded-for to the real client address
 * and drops any value the client sent, so it cannot be faked there. Locally there is no proxy and
 * every request shares one key, "unknown".
 */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
}
