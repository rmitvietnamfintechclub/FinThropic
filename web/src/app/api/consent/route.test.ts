import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/server/modules/auth";

// Permission test for POST /api/consent (#108), through the real route file and its real wrappers.
// Faked: who is signed in (auth), the controller that would save the consent (accounts), and the mock
// switch, so a test can see whether consent would have been saved, and for whom.
const fakes = vi.hoisted(() => ({
  session: null as Session | null,
  mockOn: false,
  saved: [] as string[],
  mocked: 0,
}));

vi.mock("@/server/modules/auth", () => ({
  authService: { getSession: async () => fakes.session },
}));

vi.mock("@/server/modules/accounts", () => ({
  consentController: {
    accept: async (_request: Request, { session }: { session: Session }) => {
      fakes.saved.push(session.userId);
      return Response.json({ consentAt: "2026-12-09T06:50:35.123Z", role: session.role });
    },
  },
}));

vi.mock("@/server/mock/config", () => ({ mockEnabled: () => fakes.mockOn }));

vi.mock("@/server/mock/handlers", () => ({
  mockConsent: async () => {
    fakes.mocked += 1;
    return Response.json({ consentAt: "2026-12-09T06:50:35.123Z", role: "member" });
  },
}));

const { POST } = await import("./route");

const sessionOf = (role: Session["role"]): Session => ({
  userId: `${role}-1`,
  role,
  accessToken: "tok",
  consentAt: null,
});

const post = () => POST(new Request("http://localhost/api/consent", { method: "POST" }));

beforeEach(() => {
  fakes.session = null;
  fakes.mockOn = false;
  fakes.saved = [];
  fakes.mocked = 0;
});

describe("POST /api/consent permissions", () => {
  it("refuses a guest with 401 and saves nothing", async () => {
    const response = await post();
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ error: "unauthenticated" });
    expect(fakes.saved).toEqual([]);
  });

  it.each(["member", "ebmb", "admin"] as const)(
    "lets a signed-in %s accept, for themselves only",
    async (role) => {
      fakes.session = sessionOf(role);
      const response = await post();
      expect(response.status).toBe(200);
      expect(fakes.saved).toEqual([`${role}-1`]);
    },
  );

  it("lets the mock answer while it is on, and never touches the real one", async () => {
    fakes.mockOn = true;
    fakes.session = sessionOf("member");
    expect((await post()).status).toBe(200);
    expect(fakes.mocked).toBe(1);
    expect(fakes.saved).toEqual([]);
  });
});
