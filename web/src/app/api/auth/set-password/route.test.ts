// @vitest-environment node
// Server code: the default browser-like environment hides some headers, as a browser does.
import { describe, expect, it, vi } from "vitest";
import type * as AuthModule from "@/server/modules/auth";

// The real route file, with a fake controller behind it that counts the requests that reach it.
const fakes = vi.hoisted(() => ({ calls: 0 }));

vi.mock("@/server/modules/auth", async (importActual) => {
  const real = await importActual<typeof AuthModule>();
  return {
    SET_PASSWORD_LIMITS: real.SET_PASSWORD_LIMITS,
    passwordController: {
      setPassword: async () => {
        fakes.calls += 1;
        return new Response(null, { status: 204 });
      },
    },
  };
});

const { POST } = await import("./route");

function attempt(ip: string) {
  return POST(
    new Request("http://localhost/api/auth/set-password", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify({ tokenHash: "hash", type: "recovery", password: "x".repeat(15) }),
    }),
  );
}

describe("POST /api/auth/set-password limits", () => {
  it("allows 10 attempts per IP in 15 minutes, then answers 429 with Retry-After", async () => {
    for (let i = 0; i < 10; i += 1) expect((await attempt("10.0.2.1")).status).toBe(204);

    const refused = await attempt("10.0.2.1");
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("900");
    await expect(refused.json()).resolves.toMatchObject({ error: "rate_limited" });
    expect(fakes.calls).toBe(10);
    // Another network is not affected.
    expect((await attempt("10.0.2.2")).status).toBe(204);
  });
});
