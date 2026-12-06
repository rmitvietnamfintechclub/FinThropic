// @vitest-environment node
// Server code: the default browser-like environment hides cookie headers, as a browser does.
import { NextRequest } from "next/server";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CookieToSet, SessionCookies } from "@/server/modules/auth";

// What the fake refresher writes, and the redirect the fake mock guard answers with.
const fakes = vi.hoisted(() => ({
  written: [] as CookieToSet[],
  headers: {} as Record<string, string>,
  redirect: null as string | null,
  refreshed: 0,
}));

vi.mock("@/server/modules/auth", () => ({
  sessionRefresher: {
    refresh: async (cookies: SessionCookies) => {
      fakes.refreshed += 1;
      if (fakes.written.length > 0) cookies.setAll(fakes.written, fakes.headers);
    },
  },
}));
vi.mock("@/server/mock/guard", () => ({ mockRedirect: () => fakes.redirect }));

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

/** The Cookie header the page or route of this request will see. */
function forwardedCookie(response: Response) {
  return response.headers.get("x-middleware-request-cookie") ?? "";
}

beforeEach(() => {
  fakes.written = [];
  fakes.headers = {};
  fakes.redirect = null;
  fakes.refreshed = 0;
});

describe("proxy", () => {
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
    fakes.written = [NEW];
    fakes.redirect = "/consent";
    const response = await proxy(request("/chat"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost/consent");
    expect(response.headers.getSetCookie().join("\n")).toContain("finthropic-session=base64-new");
  });

  it("asks the mock guard only about the pages it guards", async () => {
    fakes.redirect = "/sign-in";
    expect((await proxy(request("/"))).status).toBe(200);
    expect((await proxy(request("/api/users"))).status).toBe(200);
    expect((await proxy(request("/chatter"))).status).toBe(200);
    expect((await proxy(request("/admin/users"))).status).toBe(307);
    expect((await proxy(request("/chat"))).status).toBe(307);
    expect((await proxy(request("/consent"))).status).toBe(307);
  });
});

describe("proxy matcher", () => {
  it.each(["/", "/chat", "/admin/users", "/api/users", "/api/auth/sign-in", "/sign-in"])(
    "runs on %s",
    (url) => expect(unstable_doesMiddlewareMatch({ config, url })).toBe(true),
  );

  it.each(["/_next/static/chunks/app.js", "/_next/image", "/favicon.ico", "/logo.svg", "/a/b.png"])(
    "skips %s",
    (url) => expect(unstable_doesMiddlewareMatch({ config, url })).toBe(false),
  );
});
