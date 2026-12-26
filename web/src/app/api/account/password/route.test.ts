import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ControllerModule from "@/server/modules/auth/controllers/ownPassword.controller";
import { callAs } from "@/test/permissions";

// The route file with the real controller and limit; only the service's work is faked.
const fakes = vi.hoisted(() => ({ changes: [] as string[] }));

vi.mock("@/server/mock/config", () => ({ mockEnabled: () => false }));
vi.mock("@/server/modules/auth", async () => {
  const { createOwnPasswordController } = await vi.importActual<typeof ControllerModule>(
    "@/server/modules/auth/controllers/ownPassword.controller",
  );
  return {
    ...(await import("@/test/permissions")).fakeAuthModule,
    CHANGE_PASSWORD_LIMIT: { limit: 5, windowSeconds: 900 },
    ownPasswordController: createOwnPasswordController({
      change: async (_cookies, userId, { currentPassword }) => {
        if (currentPassword === "weak") return "refused";
        if (currentPassword !== "old") return "wrong_password";
        fakes.changes.push(userId);
        return "changed";
      },
    }),
  };
});

const { POST } = await import("./route");

const change = (
  caller: "member" | "ebmb" | "admin",
  currentPassword: string,
  newPassword: string,
) =>
  callAs(caller, POST, {
    url: "http://localhost/api/account/password",
    body: { currentPassword, newPassword },
  });
const NEW = "a new password of 15+";

beforeEach(() => {
  fakes.changes = [];
});

describe("POST /api/account/password", () => {
  it("answers 204 with no body for the session's own account", async () => {
    const response = await change("member", "old", NEW);
    expect(response.status).toBe(204);
    expect(fakes.changes).toEqual(["member-user"]);
  });

  it.each([
    ["a wrong current password", "guess", NEW, "invalid_request"],
    ["a new password that is too short", "old", "short", "invalid_request"],
    ["the same password again", NEW, NEW, "invalid_request"],
    ["a new password Auth refuses", "weak", NEW, "password_refused"],
  ])("answers 400 for %s", async (_name, current, next, error) => {
    const response = await change("ebmb", current, next);
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error });
    expect(fakes.changes).toEqual([]);
  });

  it("answers 429 after 5 wrong tries on one account, and leaves the others alone", async () => {
    for (let i = 0; i < 5; i += 1) expect((await change("admin", "guess", NEW)).status).toBe(400);
    const refused = await change("admin", "old", NEW);
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("900");
    expect((await change("member", "old", NEW)).status).toBe(204);
  });
});
