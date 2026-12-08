// @vitest-environment node
// Server code: the default browser-like environment hides Set-Cookie and drops Cookie headers.
import { describe, expect, it } from "vitest";
import type { CookieToSet } from "../interfaces/auth.interface";
import { cookieJar } from "./cookieJar";

const request = new Request("http://localhost/api/auth/sign-in", {
  headers: { cookie: "theme=dark; finthropic-session=old; empty=" },
});
const set = (name: string, value: string, maxAge = 100): CookieToSet => ({
  name,
  value,
  options: { path: "/", httpOnly: true, maxAge },
});

describe("cookieJar", () => {
  it("starts with the request's cookies, leaving out empty ones", () => {
    expect(cookieJar(request).cookies.getAll()).toEqual([
      { name: "theme", value: "dark" },
      { name: "finthropic-session", value: "old" },
    ]);
  });

  it("lets a later read see earlier writes and removals", () => {
    const { cookies } = cookieJar(request);
    cookies.setAll([set("finthropic-session", "new"), set("finthropic-session.1", "more")], {});
    expect(cookies.getAll()).toContainEqual({ name: "finthropic-session", value: "new" });
    expect(cookies.getAll()).toContainEqual({ name: "finthropic-session.1", value: "more" });

    cookies.setAll([set("finthropic-session", "", 0), set("finthropic-session.1", "", 0)], {});
    expect(cookies.getAll()).toEqual([{ name: "theme", value: "dark" }]);
  });

  it("writes each changed cookie once, the last write winning, with the cache headers", () => {
    const { cookies, apply } = cookieJar(request);
    cookies.setAll([set("finthropic-session", "new")], { "Cache-Control": "no-store" });
    cookies.setAll([set("finthropic-session", "", 0)], {});
    const response = apply(new Response(null));
    const setCookie = response.headers.getSetCookie();
    expect(setCookie).toHaveLength(1);
    expect(setCookie[0]).toMatch(/^finthropic-session=;/);
    expect(setCookie[0]).toMatch(/Max-Age=0/i);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("adds nothing when nothing changed", () => {
    const response = cookieJar(request).apply(new Response(null));
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(response.headers.get("cache-control")).toBeNull();
  });
});
