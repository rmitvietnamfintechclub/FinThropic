// @vitest-environment node
// Server code: the default browser-like environment hides some headers, as a browser does.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as AuthModule from "@/server/modules/auth";

// The real route file, with fakes behind it: the password "right" signs in, anything else is refused.
const fakes = vi.hoisted(() => ({ mock: false, mockCalls: 0, realCalls: 0 }));

vi.mock("@/server/mock/config", () => ({ mockEnabled: () => fakes.mock }));
vi.mock("@/server/mock/handlers", () => ({
  mockSignIn: async () => {
    fakes.mockCalls += 1;
    return Response.json({ role: "member" });
  },
}));
vi.mock("@/server/modules/auth", async (importActual) => {
  const real = await importActual<typeof AuthModule>();
  return {
    SIGN_IN_LIMITS: real.SIGN_IN_LIMITS,
    authController: {
      signIn: async (request: Request) => {
        fakes.realCalls += 1;
        const body = (await request.json()) as { password: string };
        return body.password === "right"
          ? Response.json({ role: "member" })
          : Response.json({ error: "unauthenticated" }, { status: 401 });
      },
    },
  };
});

const { POST } = await import("./route");

// The limits are kept in memory for the whole file, so each test uses its own addresses.
let nextIp = 1;
const freshIp = () => `10.0.0.${nextIp++}`;

function attempt(ip: string, email: string, password = "wrong") {
  return POST(
    new Request("http://localhost/api/auth/sign-in", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify({ email, password }),
    }),
  );
}

beforeEach(() => {
  fakes.mock = false;
  fakes.mockCalls = 0;
  fakes.realCalls = 0;
});

describe("POST /api/auth/sign-in limits", () => {
  it("allows 5 attempts per IP and email in 15 minutes, then answers 429 with Retry-After", async () => {
    const ip = freshIp();
    for (let i = 0; i < 5; i += 1) expect((await attempt(ip, "a@example.com")).status).toBe(401);

    const refused = await attempt(ip, "a@example.com", "right");
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("900");
    await expect(refused.json()).resolves.toMatchObject({ error: "rate_limited" });
    // Refused before the password was checked, so even the right one does not get through.
    expect(fakes.realCalls).toBe(5);
  });

  it("counts an email in any case as the same email", async () => {
    const ip = freshIp();
    for (let i = 0; i < 5; i += 1) await attempt(ip, "A@Example.com");
    expect((await attempt(ip, "a@example.com")).status).toBe(429);
  });

  it("does not lock the same email out on another network", async () => {
    const ip = freshIp();
    for (let i = 0; i < 5; i += 1) await attempt(ip, "victim@example.com");
    expect((await attempt(freshIp(), "victim@example.com", "right")).status).toBe(200);
  });

  it("does not count successful sign-ins", async () => {
    const ip = freshIp();
    for (let i = 0; i < 8; i += 1) {
      expect((await attempt(ip, "b@example.com", "right")).status).toBe(200);
    }
  });

  it("allows 30 attempts per IP across emails, then answers 429", async () => {
    const ip = freshIp();
    for (let i = 0; i < 30; i += 1) {
      expect((await attempt(ip, `user${i}@example.com`)).status).toBe(401);
    }
    expect((await attempt(ip, "new@example.com", "right")).status).toBe(429);
  });

  it("counts a malformed body against the IP", async () => {
    const ip = freshIp();
    for (let i = 0; i < 30; i += 1) {
      await POST(
        new Request("http://localhost/api/auth/sign-in", {
          method: "POST",
          headers: { "x-forwarded-for": ip },
          body: "not json",
        }),
      );
    }
    expect((await attempt(ip, "c@example.com", "right")).status).toBe(429);
  });
});

describe("POST /api/auth/sign-in mock switch", () => {
  it("answers from the mock while MOCK_AUTH_ENABLED is on, without limits", async () => {
    fakes.mock = true;
    const ip = freshIp();
    for (let i = 0; i < 10; i += 1) expect((await attempt(ip, "a@example.com")).status).toBe(200);
    expect(fakes.mockCalls).toBe(10);
    expect(fakes.realCalls).toBe(0);
  });
});
