import type { Session } from "@/server/modules/auth";

// Permission test harness (PBI-018.1, docs/PERMISSIONS.md). A test calls a real route file as one of
// the five callers and fakes only the auth module's door, so the real wrappers (withAuth, withRole,
// withConsent) decide. Use it in a test file like this:
//
//   vi.mock("@/server/modules/auth", async () => (await import("@/test/permissions")).fakeAuthModule);
//   const response = await callAs("member", GET, { url: "http://localhost/api/audit" });

/** Who makes the request. `guest` has no session; `deactivated` signed in once but is now refused. */
export type Caller = "guest" | "member" | "ebmb" | "admin" | "deactivated";

export const CALLERS: readonly Caller[] = ["guest", "member", "ebmb", "admin", "deactivated"];

/** What a route file exports. */
export type Route = (request: Request) => Promise<Response>;

export interface CallOptions {
  url: string;
  method?: string;
  /** Sent as JSON when given. */
  body?: unknown;
  /** Defaults to accepted; pass null for a caller who has not accepted the privacy notice yet. */
  consentAt?: string | null;
}

const current = { session: null as Session | null };

/** The stand-in for `@/server/modules/auth` that `callAs` drives. */
export const fakeAuthModule = {
  authService: { getSession: async () => current.session },
};

/**
 * The session the real `authService.getSession` returns for a caller. A deactivated account gets
 * null, the same as a guest: the profile status is checked on every request (auth.service.ts).
 */
export function sessionFor(
  caller: Caller,
  consentAt: string | null = "2026-12-01T00:00:00Z",
): Session | null {
  if (caller === "guest" || caller === "deactivated") return null;
  return { userId: `${caller}-user`, role: caller, accessToken: `${caller}-token`, consentAt };
}

/** Calls `route` as `caller` and returns its response. */
export async function callAs(
  caller: Caller,
  route: Route,
  options: CallOptions,
): Promise<Response> {
  current.session = sessionFor(caller, options.consentAt);
  const init: RequestInit = {
    method: options.method ?? (options.body === undefined ? "GET" : "POST"),
  };
  if (options.body !== undefined) {
    init.body = JSON.stringify(options.body);
    init.headers = { "content-type": "application/json" };
  }
  return route(new Request(options.url, init));
}

/** The status and error code each caller gets from a route that only `allowed` may call. */
export function expectedFor(caller: Caller, allowed: readonly Caller[]) {
  if (allowed.includes(caller)) return { status: "allowed" as const };
  if (caller === "guest" || caller === "deactivated") {
    return { status: 401, error: "unauthenticated" } as const;
  }
  return { status: 403, error: "forbidden" } as const;
}
