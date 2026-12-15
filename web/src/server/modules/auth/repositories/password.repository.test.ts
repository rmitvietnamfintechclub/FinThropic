// @vitest-environment node
// Server code, with the real supabase-js client and a fake Supabase Auth behind fetch.
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { LinkSession } from "../interfaces/auth.interface";
import { SupabasePasswordRepository } from "./password.repository";

const nowSeconds = () => Math.floor(Date.now() / 1000);

function fakeJwt(userId: string) {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: userId, exp: nowSeconds() + 3600 })}.${part("sig")}`;
}

/** The session Auth answers with when it accepts a link. */
const linkSession = {
  access_token: fakeJwt("u1"),
  refresh_token: "refresh-link",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: nowSeconds() + 3600,
  user: { id: "u1", aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "" },
};

/** An error as Supabase Auth sends it. */
const authError = (status: number, code: string, msg = code) =>
  Response.json({ code, msg }, { status, headers: { "x-supabase-api-version": "2024-01-01" } });

interface Call {
  method: string;
  path: string;
  body: unknown;
  authorization: string | null;
}

/** The real supabase-js client, a new one per call as in production, with `answer` playing Auth. */
function repositoryWith(answer: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const repository = new SupabasePasswordRepository(() =>
    createClient("http://127.0.0.1:54321", "anon-key", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: async (input, init) => {
          const url = new URL(String(input));
          const call: Call = {
            method: init?.method ?? "GET",
            path: `${url.pathname}${url.search}`,
            body: init?.body ? JSON.parse(String(init.body)) : undefined,
            authorization: new Headers(init?.headers).get("authorization"),
          };
          calls.push(call);
          return answer(call);
        },
      },
    }),
  );
  return { repository, calls };
}

const link = { tokenHash: "hash-1", type: "recovery" } as const;

describe("SupabasePasswordRepository.sendResetLink", () => {
  it("asks Auth to email a reset link to the address", async () => {
    const { repository, calls } = repositoryWith(() => Response.json({}));
    await expect(repository.sendResetLink("a@example.com")).resolves.toEqual({ kind: "accepted" });
    expect(calls).toEqual([
      expect.objectContaining({
        method: "POST",
        path: "/auth/v1/recover",
        body: expect.objectContaining({ email: "a@example.com" }),
      }),
    ]);
  });

  it.each([
    ["Auth throttles emails (429)", 429, "over_email_send_rate_limit"],
    ["the mail server fails (500)", 500, "unexpected_failure"],
  ])("returns not_sent, never an error, when %s", async (_case, status, code) => {
    // Both happen only for an address with an account; an error here would reveal it has one.
    const { repository } = repositoryWith(() => authError(status, code));
    const result = await repository.sendResetLink("a@example.com");
    expect(result.kind).toBe("not_sent");
    expect(result).not.toHaveProperty("reason", expect.stringContaining("a@example.com"));
  });

  it("throws when Auth cannot be reached, which is the same for every address", async () => {
    const { repository } = repositoryWith(() => {
      throw new TypeError("fetch failed");
    });
    await expect(repository.sendResetLink("a@example.com")).rejects.toThrow("reset email failed");
  });
});

describe("SupabasePasswordRepository.openLink", () => {
  it("checks the link's token hash and type with Auth", async () => {
    const { repository, calls } = repositoryWith(() => Response.json(linkSession));
    await expect(repository.openLink({ tokenHash: "hash-2", type: "invite" })).resolves.not.toBe(
      null,
    );
    expect(calls).toEqual([
      expect.objectContaining({
        method: "POST",
        path: "/auth/v1/verify",
        body: expect.objectContaining({ token_hash: "hash-2", type: "invite" }),
      }),
    ]);
  });

  it.each([
    ["expired, used or unknown (403 otp_expired)", 403, "otp_expired"],
    ["malformed (400)", 400, "validation_failed"],
  ])("is null when Auth refuses a link that is %s", async (_case, status, code) => {
    const { repository } = repositoryWith(() => authError(status, code));
    await expect(repository.openLink(link)).resolves.toBeNull();
  });

  it.each([
    ["Auth throttles us (429)", 429],
    ["Auth fails (500)", 500],
  ])("throws when %s, so a good link is never called expired", async (_case, status) => {
    const { repository } = repositoryWith(() => authError(status, "x"));
    await expect(repository.openLink(link)).rejects.toThrow("link check failed");
  });
});

describe("the session a link opens", () => {
  /** Opens the link, then lets `after` answer every later call. */
  async function opened(after: (call: Call) => Response) {
    const { repository, calls } = repositoryWith((call) =>
      call.path === "/auth/v1/verify" ? Response.json(linkSession) : after(call),
    );
    const session = (await repository.openLink(link)) as LinkSession;
    return { session, calls };
  }

  it("sets the password with the link's own session", async () => {
    const { session, calls } = await opened(() => Response.json(linkSession.user));
    await expect(session.setPassword("a new password of 15+")).resolves.toBe("set");
    expect(calls[1]).toEqual({
      method: "PUT",
      path: "/auth/v1/user",
      body: expect.objectContaining({ password: "a new password of 15+" }),
      authorization: `Bearer ${linkSession.access_token}`,
    });
  });

  it("counts a password the account already has as set", async () => {
    const { session } = await opened(() => authError(422, "same_password"));
    await expect(session.setPassword("the old password!")).resolves.toBe("set");
  });

  it.each([
    ["too weak or too short for Auth", 422, "weak_password", "too weak for Auth"],
    // Auth's own answer to a password over 72 bytes.
    ["over 72 bytes", 400, "validation_failed", "correct horse battery staple ".repeat(3)],
  ])("is refused, not an error, when the password is %s", async (_case, status, code, password) => {
    const { session } = await opened(() =>
      authError(status, code, "Password cannot be longer than 72 characters"),
    );
    await expect(session.setPassword(password)).resolves.toBe("refused");
  });

  it.each([
    ["Auth fails", 500, "unexpected_failure"],
    ["Auth throttles us", 429, "over_request_rate_limit"],
  ])("throws when %s", async (_case, status, code) => {
    const { session } = await opened(() => authError(status, code));
    await expect(session.setPassword("a new password of 15+")).rejects.toThrow(
      `password update failed: ${status} ${code}`,
    );
  });

  it("ends every session of the account, its own too", async () => {
    const { session, calls } = await opened(() => new Response(null, { status: 204 }));
    await session.endAllSessions();
    expect(calls[1]).toMatchObject({
      method: "POST",
      path: "/auth/v1/logout?scope=global",
      authorization: `Bearer ${linkSession.access_token}`,
    });
  });
});
