// @vitest-environment node
// Server code: the default browser-like environment hides some headers, as a browser does.
import { describe, expect, it, vi } from "vitest";
import type * as AuthModule from "@/server/modules/auth";

// The real route file, with a fake controller behind it that counts the requests that reach it.
const fakes = vi.hoisted(() => ({ calls: 0 }));

vi.mock("@/server/modules/auth", async (importActual) => {
  const real = await importActual<typeof AuthModule>();
  return {
    FORGOT_PASSWORD_LIMITS: real.FORGOT_PASSWORD_LIMITS,
    passwordController: {
      forgotPassword: async () => {
        fakes.calls += 1;
        return new Response(null, { status: 202 });
      },
    },
  };
});

const { POST } = await import("./route");

// The limits are kept in memory for the whole file, so each test uses its own addresses.
let nextIp = 1;
const freshIp = () => `10.0.1.${nextIp++}`;

function ask(ip: string, email: string) {
  return POST(
    new Request("http://localhost/api/auth/forgot-password", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify({ email }),
    }),
  );
}

describe("POST /api/auth/forgot-password limits", () => {
  it("allows 3 requests per IP and email in 15 minutes, then answers 429 with Retry-After", async () => {
    const ip = freshIp();
    const before = fakes.calls;
    for (let i = 0; i < 3; i += 1) expect((await ask(ip, "a@example.com")).status).toBe(202);

    const refused = await ask(ip, "a@example.com");
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("900");
    await expect(refused.json()).resolves.toMatchObject({ error: "rate_limited" });
    // Refused before Supabase Auth is asked, so no fourth email can go out.
    expect(fakes.calls - before).toBe(3);
  });

  it("counts an email in any case as the same email", async () => {
    const ip = freshIp();
    for (let i = 0; i < 3; i += 1) await ask(ip, "A@Example.com");
    expect((await ask(ip, "a@example.com")).status).toBe(429);
  });

  it("does not stop the same email from another network", async () => {
    const ip = freshIp();
    for (let i = 0; i < 3; i += 1) await ask(ip, "victim@example.com");
    expect((await ask(freshIp(), "victim@example.com")).status).toBe(202);
  });

  it("allows 10 requests per IP across emails, then answers 429", async () => {
    const ip = freshIp();
    for (let i = 0; i < 10; i += 1) {
      expect((await ask(ip, `user${i}@example.com`)).status).toBe(202);
    }
    expect((await ask(ip, "new@example.com")).status).toBe(429);
  });

  it("counts a malformed body against the IP", async () => {
    const ip = freshIp();
    for (let i = 0; i < 10; i += 1) {
      await POST(
        new Request("http://localhost/api/auth/forgot-password", {
          method: "POST",
          headers: { "x-forwarded-for": ip },
          body: "not json",
        }),
      );
    }
    expect((await ask(ip, "c@example.com")).status).toBe(429);
  });
});
