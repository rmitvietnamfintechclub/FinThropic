// @vitest-environment node
// Server code: the default browser-like environment hides cookie headers, as a browser does.
import { NextRequest } from "next/server";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CookieToSet, SessionCookies } from "@/server/modules/auth";
import nextConfig from "../next.config";

// What the fake refresher writes, the redirect the fake mock guard answers with (undefined: the real
// guard answers), and the areas the cookie check sent a guest away from.
const fakes = vi.hoisted(() => ({
  written: [] as CookieToSet[],
  headers: {} as Record<string, string>,
  redirect: undefined as string | null | undefined,
  refreshed: 0,
  turnedAway: [] as string[],
}));

const env = vi.hoisted(() => ({
  NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
  NODE_ENV: "production",
  MOCK_AUTH_ENABLED: false,
  MOCK_AUTH_ACCOUNTS: "",
}));
vi.mock("@/server/config/env", () => ({ getEnv: () => env }));

vi.mock("@/server/modules/auth", () => ({
  sessionRefresher: {
    refresh: async (cookies: SessionCookies) => {
      fakes.refreshed += 1;
      if (fakes.written.length > 0) cookies.setAll(fakes.written, fakes.headers);
    },
  },
  // Simplified stand-ins: the real rules have their own tests (sessionCookie.validator.test.ts,
  // pageAccess.service.test.ts). These only show what the proxy asks and what it does with the answer.
  hasSessionCookie: (cookies: { name: string; value: string }[]) =>
    cookies.some(({ name, value }) => name.startsWith("finthropic-session") && value !== ""),
  pageRedirect: (area: string, session: unknown) => {
    expect(session).toBeNull();
    fakes.turnedAway.push(area);
    return "/sign-in";
  },
}));
// A redirect set by a test wins; otherwise the real guard answers, driven by the fake env above.
vi.mock("@/server/mock/guard", async (importOriginal) => {
  const actual = await importOriginal<{
    mockRedirect: (path: string, cookie: string | null) => string | null;
  }>();
  return {
    mockRedirect: (path: string, cookie: string | null) =>
      fakes.redirect !== undefined ? fakes.redirect : actual.mockRedirect(path, cookie),
  };
});

const { config, proxy } = await import("./proxy");

const NEW: CookieToSet = {
  name: "finthropic-session",
  value: "base64-new",
  options: { path: "/", httpOnly: true, sameSite: "lax", secure: true, maxAge: 34560000 },
};
const GONE: CookieToSet = {
  name: "finthropic-session.1",
  value: "",
  options: { path: "/", httpOnly: true, sameSite: "lax", secure: true, maxAge: 0 },
};
const CACHE = { "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0" };

function request(path: string) {
  return new NextRequest(`http://localhost${path}`, {
    headers: { cookie: "finthropic-session.0=base64-old; finthropic-session.1=rest; theme=dark" },
  });
}

/** A visitor with no session cookie. */
function guest(path: string) {
  return new NextRequest(`http://localhost${path}`, { headers: { cookie: "theme=dark" } });
}

/** TEMPORARY (ADR 0020): turns the mock on, which never happens in a production build. */
function mockOn() {
  env.NODE_ENV = "development";
  env.MOCK_AUTH_ENABLED = true;
}

/** The Cookie header the page or route of this request will see. */
function forwardedCookie(response: Response) {
  return response.headers.get("x-middleware-request-cookie") ?? "";
}

const policyOf = (response: Response) => response.headers.get("content-security-policy") ?? "";
const nonceOf = (policy: string) => /'nonce-([^']+)'/.exec(policy)?.[1];

beforeEach(() => {
  fakes.written = [];
  fakes.headers = {};
  fakes.redirect = undefined;
  fakes.refreshed = 0;
  fakes.turnedAway = [];
  env.NODE_ENV = "production";
  env.MOCK_AUTH_ENABLED = false;
});

describe("proxy: session refresh", () => {
  it("changes nothing when there is nothing to refresh", async () => {
    const response = await proxy(request("/api/users"));
    expect(fakes.refreshed).toBe(1);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("cache-control")).toBeNull();
  });

  it("sends refreshed cookies both ways: to this request's route and back to the browser", async () => {
    fakes.written = [NEW, GONE];
    fakes.headers = CACHE;
    const response = await proxy(request("/api/users"));

    // Upstream: the route reads the new session, and the removed chunk is gone.
    expect(forwardedCookie(response)).toContain("finthropic-session=base64-new");
    expect(forwardedCookie(response)).not.toContain("finthropic-session.1");
    expect(forwardedCookie(response)).toContain("theme=dark");

    // Downstream: the browser stores the new cookie with its options and drops the old chunk.
    const setCookie = response.headers.getSetCookie();
    const fresh = setCookie.find((line) => line.startsWith("finthropic-session="));
    expect(fresh).toMatch(/HttpOnly/i);
    expect(fresh).toMatch(/Secure/i);
    expect(fresh).toMatch(/SameSite=lax/i);
    expect(setCookie.find((line) => line.startsWith("finthropic-session.1="))).toMatch(
      /Max-Age=0/i,
    );
    expect(response.headers.get("cache-control")).toContain("no-store");
    // Not handed to Next's page cookie store, which would write each cookie a second time.
    expect(response.headers.get("x-middleware-set-cookie")).toBeNull();
    expect(setCookie.filter((line) => line.startsWith("finthropic-session=")).length).toBe(1);
  });

  it.each(["/api/auth/sign-in", "/api/auth/sign-out"])(
    "leaves %s alone: it writes the session itself",
    async (path) => {
      fakes.written = [NEW];
      const response = await proxy(request(path));
      expect(fakes.refreshed).toBe(0);
      expect(response.headers.get("set-cookie")).toBeNull();
    },
  );

  it("keeps the refreshed cookies on a mock redirect", async () => {
    mockOn();
    fakes.written = [NEW];
    fakes.redirect = "/consent";
    const response = await proxy(request("/chat"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost/consent");
    expect(response.headers.getSetCookie().join("\n")).toContain("finthropic-session=base64-new");
  });

  it("asks the mock guard only about the pages it guards", async () => {
    mockOn();
    fakes.redirect = "/sign-in";
    expect((await proxy(request("/"))).status).toBe(200);
    expect((await proxy(request("/api/users"))).status).toBe(200);
    expect((await proxy(request("/chatter"))).status).toBe(200);
    expect((await proxy(request("/admin/users"))).status).toBe(307);
    expect((await proxy(request("/chat"))).status).toBe(307);
    expect((await proxy(request("/consent"))).status).toBe(307);
  });
});

describe("proxy: Content Security Policy", () => {
  it("sets the policy on a page with a nonce, strict-dynamic and the Supabase origin", async () => {
    const policy = policyOf(await proxy(request("/")));
    expect(policy).toContain("default-src 'self'");
    expect(policy).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'(;|$)/);
    expect(policy).toContain("connect-src 'self' https://example.supabase.co");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("object-src 'none'");
    expect(policy).not.toContain("unsafe-eval");
    // Style elements need the nonce; only style="" attributes are let through (ADR 0032).
    expect(policy).toMatch(/style-src-elem 'self' 'nonce-[^']+'(;|$)/);
    expect(policy).toContain("style-src-attr 'unsafe-inline'");
    expect(policy.match(/unsafe-inline/g)).toHaveLength(1);
  });

  it("makes a fresh nonce for every request and passes it to the page render", async () => {
    const first = await proxy(request("/"));
    const second = await proxy(request("/"));
    const nonce = nonceOf(policyOf(first));
    expect(nonce).toBeTruthy();
    expect(nonce).not.toBe(nonceOf(policyOf(second)));
    // NextResponse.next({ request: { headers } }) forwards the request headers this way.
    expect(first.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
    expect(first.headers.get("x-middleware-request-content-security-policy")).toBe(policyOf(first));
  });

  it("forwards the refreshed cookie together with the nonce, so the page renders with the new session", async () => {
    fakes.written = [NEW, GONE];
    const response = await proxy(request("/"));
    const nonce = nonceOf(policyOf(response));
    expect(nonce).toBeTruthy();
    expect(response.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
    expect(forwardedCookie(response)).toContain("finthropic-session=base64-new");
    expect(forwardedCookie(response)).not.toContain("finthropic-session.1");
  });

  it("allows eval and inline style elements in development only", async () => {
    env.NODE_ENV = "development";
    const policy = policyOf(await proxy(request("/")));
    expect(policy).toContain("'unsafe-eval'");
    expect(policy).toContain("style-src-elem 'self' 'unsafe-inline'");
    // Scripts keep the nonce in development too.
    expect(policy).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
  });

  it("keeps the policy on a mock redirect", async () => {
    mockOn();
    fakes.redirect = "/sign-in";
    const response = await proxy(request("/chat"));
    expect(response.status).toBe(307);
    expect(policyOf(response)).toContain("'strict-dynamic'");
  });

  it("gives API routes no policy from the proxy and no nonce (next.config.ts sets theirs)", async () => {
    expect(unstable_doesMiddlewareMatch({ config, url: "/api/health" })).toBe(true);
    const response = await proxy(request("/api/health"));
    expect(response.headers.get("content-security-policy")).toBeNull();
    expect(response.headers.get("x-middleware-request-x-nonce")).toBeNull();
  });
});

describe("proxy: guests on the guarded pages (#126, option b)", () => {
  it.each([
    ["/chat", "member"],
    ["/chat/abc", "member"],
    ["/consent", "consent"],
    ["/admin", "admin"],
    ["/admin/accounts", "admin"],
  ])("sends a guest on %s to /sign-in with a real 307", async (path, area) => {
    const response = await proxy(guest(path));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost/sign-in");
    expect(fakes.turnedAway).toEqual([area]);
    // The redirect is a page response like any other: it keeps the policy.
    expect(policyOf(response)).toContain("'strict-dynamic'");
  });

  it.each(["/chat", "/consent", "/admin/accounts"])(
    "lets %s through when a session cookie is there: the layout does the real check",
    async (path) => {
      const response = await proxy(request(path));
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(fakes.turnedAway).toEqual([]);
    },
  );

  it.each([
    "/",
    "/sign-in",
    "/chatter",
    "/administrator",
    "/api/users",
    "/api/chat",
    "/api/health",
  ])("leaves %s alone without a cookie", async (path) => {
    const response = await proxy(guest(path));
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(fakes.turnedAway).toEqual([]);
  });

  it("checks after the refresh: a session the refresh removed counts as no session", async () => {
    const gone = (name: string): CookieToSet => ({ ...GONE, name });
    fakes.written = [gone("finthropic-session.0"), gone("finthropic-session.1")];
    const response = await proxy(request("/chat"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost/sign-in");
    // The browser is still told to drop the old cookies.
    const removed = response.headers.getSetCookie().filter((line) => /Max-Age=0/i.test(line));
    expect(removed).toHaveLength(2);
  });

  it("steps aside while the mock is on: the mock guard decides", async () => {
    mockOn();
    fakes.redirect = null;
    const shown = await proxy(guest("/chat"));
    expect(shown.status).toBe(200);
    fakes.redirect = "/consent";
    const sent = await proxy(guest("/admin"));
    expect(sent.headers.get("location")).toBe("http://localhost/consent");
    expect(fakes.turnedAway).toEqual([]);
  });
});

describe("proxy: TEMPORARY mock guard (ADR 0020)", () => {
  it("does nothing to the page when the mock is off", async () => {
    const response = await proxy(request("/chat"));
    expect(response.headers.get("location")).toBeNull();
    expect(policyOf(response)).toContain("'strict-dynamic'");
  });

  it("never redirects a page outside the mock's paths, even with the mock on", async () => {
    mockOn();
    expect((await proxy(request("/"))).headers.get("location")).toBeNull();
    expect((await proxy(request("/sign-in"))).headers.get("location")).toBeNull();
    expect((await proxy(request("/chat"))).headers.get("location")).toBe(
      "http://localhost/sign-in",
    );
  });
});

describe("proxy matcher", () => {
  it.each(["/", "/chat", "/admin/users", "/api/users", "/api/auth/sign-in", "/sign-in"])(
    "runs on %s",
    (url) => expect(unstable_doesMiddlewareMatch({ config, url })).toBe(true),
  );

  it.each([
    "/_next/static/chunks/app.js",
    "/_next/image",
    "/favicon.ico",
    "/logo.svg",
    "/a/b.png",
    "/brand/intro-gate.js",
  ])("skips %s", (url) => expect(unstable_doesMiddlewareMatch({ config, url })).toBe(false));
});

describe("next.config: API routes", () => {
  it("gives /api/* a policy that allows nothing", async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const api = rules.find((rule) => rule.source === "/api/:path*");
    expect(api?.headers).toContainEqual({
      key: "Content-Security-Policy",
      value: "default-src 'none'; frame-ancestors 'none'",
    });
    // The page policy comes from the proxy only, so a page never gets two policies.
    const all = rules.find((rule) => rule.source === "/:path*");
    expect(all?.headers.map((header) => header.key)).not.toContain("Content-Security-Policy");
  });
});
