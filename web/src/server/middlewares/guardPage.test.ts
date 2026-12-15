import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Role, Session, SessionSource } from "@/server/modules/auth";
import { createGuardPage } from "./guardPage";

// next/navigation's redirect() throws to stop the render; the fake does the same, so a test can see
// that nothing after it ran. next/headers gives the page request's headers.
const next = vi.hoisted(() => ({
  redirect: vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
  headers: vi.fn(async () => new Headers({ cookie: "finthropic-session=base64-abc" })),
}));
vi.mock("next/navigation", () => ({ redirect: next.redirect }));
vi.mock("next/headers", () => ({ headers: next.headers }));

/** A session that has accepted the privacy notice (#108); the consent rules are in pageAccess.service.test.ts. */
const sessionOf = (role: Role): Session => ({
  userId: "u1",
  role,
  accessToken: "tok",
  consentAt: "2026-12-09T06:50:35.123Z",
});

/** A guard whose auth service answers with `session` and records what it was asked with. */
function guardWith(session: Session | null, mockOn = false) {
  const asked: SessionSource[] = [];
  const guard = createGuardPage(
    {
      getSession: async (source) => {
        asked.push(source);
        return session;
      },
    },
    () => mockOn,
  );
  return { guard, asked };
}

beforeEach(() => vi.clearAllMocks());

describe("guardPage", () => {
  it("sends a guest who opens the chat to sign-in", async () => {
    const { guard } = guardWith(null);
    await expect(guard("member")).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(next.redirect).toHaveBeenCalledWith("/sign-in");
  });

  it("sends someone who has not accepted the notice to /consent, and shows them the notice (#108)", async () => {
    const pending: Session = { ...sessionOf("member"), consentAt: null };
    await expect(guardWith(pending).guard("member")).rejects.toThrow("NEXT_REDIRECT /consent");
    await expect(guardWith(pending).guard("consent")).resolves.toBeUndefined();
  });

  it("sends a member who opens the admin area to the chat", async () => {
    const { guard } = guardWith(sessionOf("member"));
    await expect(guard("admin")).rejects.toThrow("NEXT_REDIRECT /chat");
  });

  it("sends a signed-in Admin who opens sign-in to the admin area", async () => {
    const { guard } = guardWith(sessionOf("admin"));
    await expect(guard("guest")).rejects.toThrow("NEXT_REDIRECT /admin");
  });

  it("lets the page render when the rules allow it", async () => {
    const { guard } = guardWith(sessionOf("admin"));
    await expect(guard("admin")).resolves.toBeUndefined();
    await expect(guardWith(sessionOf("ebmb")).guard("member")).resolves.toBeUndefined();
    await expect(guardWith(null).guard("guest")).resolves.toBeUndefined();
    expect(next.redirect).not.toHaveBeenCalled();
  });

  it("reads the session from the page request's own headers", async () => {
    const { guard, asked } = guardWith(sessionOf("member"));
    await guard("member");
    expect(asked).toHaveLength(1);
    expect(asked[0]?.headers.get("cookie")).toBe("finthropic-session=base64-abc");
  });

  it("steps aside while the mock is on: no session lookup, no redirect (ADR 0020)", async () => {
    const { guard, asked } = guardWith(null, true);
    await expect(guard("admin")).resolves.toBeUndefined();
    expect(asked).toEqual([]);
    expect(next.redirect).not.toHaveBeenCalled();
  });

  it("reads the request before asking about the mock, so next build never runs the env check", async () => {
    const order: string[] = [];
    next.headers.mockImplementationOnce(async () => {
      order.push("headers");
      return new Headers();
    });
    const guard = createGuardPage({ getSession: async () => null }, () => {
      order.push("mock");
      return true;
    });
    await guard("member");
    expect(order).toEqual(["headers", "mock"]);
  });

  it("fails closed when the session lookup throws: the page is not shown", async () => {
    const guard = createGuardPage(
      {
        getSession: async () => {
          throw new Error("Supabase Auth unreachable");
        },
      },
      () => false,
    );
    await expect(guard("admin")).rejects.toThrow("Supabase Auth unreachable");
    expect(next.redirect).not.toHaveBeenCalled();
  });
});
