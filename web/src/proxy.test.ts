// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import nextConfig from "../next.config";
import { config, proxy } from "./proxy";

const env = vi.hoisted(() => ({
  NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
  NODE_ENV: "production",
  MOCK_AUTH_ENABLED: false,
  MOCK_AUTH_ACCOUNTS: "",
}));
vi.mock("@/server/config/env", () => ({ getEnv: () => env }));

const request = (path: string) => new NextRequest(new URL(path, "http://localhost"));
const policyOf = (response: Response) => response.headers.get("content-security-policy") ?? "";
const nonceOf = (policy: string) => /'nonce-([^']+)'/.exec(policy)?.[1];

describe("proxy: Content Security Policy", () => {
  beforeEach(() => {
    env.NODE_ENV = "production";
    env.MOCK_AUTH_ENABLED = false;
  });

  it("sets the policy on a page with a nonce, strict-dynamic and the Supabase origin", () => {
    const policy = policyOf(proxy(request("/")));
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

  it("makes a fresh nonce for every request and passes it to the page render", () => {
    const first = proxy(request("/"));
    const second = proxy(request("/"));
    const nonce = nonceOf(policyOf(first));
    expect(nonce).toBeTruthy();
    expect(nonce).not.toBe(nonceOf(policyOf(second)));
    // NextResponse.next({ request: { headers } }) forwards the request headers this way.
    expect(first.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
    expect(first.headers.get("x-middleware-request-content-security-policy")).toBe(policyOf(first));
  });

  it("allows eval and inline style elements in development only", () => {
    env.NODE_ENV = "development";
    const policy = policyOf(proxy(request("/")));
    expect(policy).toContain("'unsafe-eval'");
    expect(policy).toContain("style-src-elem 'self' 'unsafe-inline'");
    // Scripts keep the nonce in development too.
    expect(policy).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
  });

  it("runs on pages, not on API routes, build output or public files", () => {
    const [source] = config.matcher;
    const runsOn = (path: string) => new RegExp(`^${source}$`).test(path);
    for (const path of ["/", "/sign-in", "/consent", "/chat", "/admin/documents"]) {
      expect(runsOn(path), path).toBe(true);
    }
    for (const path of ["/api/health", "/_next/static/chunks/a.js", "/brand/intro-gate.js"]) {
      expect(runsOn(path), path).toBe(false);
    }
  });
});

describe("proxy: TEMPORARY mock guard (ADR 0020)", () => {
  it("does nothing to the policy or the page when the mock is off", () => {
    const response = proxy(request("/chat"));
    expect(response.headers.get("location")).toBeNull();
    expect(policyOf(response)).toContain("'strict-dynamic'");
  });

  it("never redirects a page outside the mock's paths, even with the mock on", () => {
    env.NODE_ENV = "development";
    env.MOCK_AUTH_ENABLED = true;
    expect(proxy(request("/")).headers.get("location")).toBeNull();
    expect(proxy(request("/sign-in")).headers.get("location")).toBeNull();
    expect(proxy(request("/chat")).headers.get("location")).toBe("http://localhost/sign-in");
  });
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
