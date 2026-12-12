import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as AuthModule from "@/server/modules/auth";
import type { Role, Session } from "@/server/modules/auth";
import AdminAreaLayout from "./(admin)/layout";
import GuestAreaLayout from "./(guest)/layout";
import MemberAreaLayout from "./(member)/layout";

// The three route-group layouts of #126, run through the real guard and the real page rules. Only
// Next.js (headers, redirect), the session lookup and the mock switch are faked.

const fakes = vi.hoisted(() => ({
  session: null as Session | null,
  redirect: vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));
vi.mock("next/navigation", () => ({ redirect: fakes.redirect }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/mock/config", () => ({ mockEnabled: () => false }));
vi.mock("@/server/modules/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof AuthModule>()),
  authService: { getSession: async () => fakes.session },
}));

const signedInAs = (role: Role | null) => {
  fakes.session = role ? { userId: "u1", role, accessToken: "tok" } : null;
};
const page: ReactNode = <p>the page</p>;

beforeEach(() => {
  vi.clearAllMocks();
  signedInAs(null);
});

describe("route-group layouts (#126)", () => {
  it("a guest who opens /chat is sent to sign-in, and the page is never returned", async () => {
    await expect(MemberAreaLayout({ children: page })).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(fakes.redirect).toHaveBeenCalledWith("/sign-in");
  });

  it("a guest who opens /admin is sent to sign-in", async () => {
    await expect(AdminAreaLayout({ children: page })).rejects.toThrow("NEXT_REDIRECT /sign-in");
  });

  it.each(["member", "ebmb"] as const)(
    "a %s who opens /admin is refused: sent to /chat",
    async (role) => {
      signedInAs(role);
      await expect(AdminAreaLayout({ children: page })).rejects.toThrow("NEXT_REDIRECT /chat");
    },
  );

  it("an Admin gets the admin page unchanged", async () => {
    signedInAs("admin");
    await expect(AdminAreaLayout({ children: page })).resolves.toBe(page);
  });

  it.each(["member", "ebmb", "admin"] as const)(
    "a %s gets the chat page unchanged",
    async (role) => {
      signedInAs(role);
      await expect(MemberAreaLayout({ children: page })).resolves.toBe(page);
    },
  );

  it("a guest gets the sign-in page; a signed-in person is sent to their start page", async () => {
    await expect(GuestAreaLayout({ children: page })).resolves.toBe(page);
    signedInAs("member");
    await expect(GuestAreaLayout({ children: page })).rejects.toThrow("NEXT_REDIRECT /chat");
    signedInAs("admin");
    await expect(GuestAreaLayout({ children: page })).rejects.toThrow("NEXT_REDIRECT /admin");
  });
});
