import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/server/config/database.types";
import {
  AccountNotFoundError,
  EmailRateLimitError,
  EmailTakenError,
  NotInvitableError,
} from "../errors";
import { SupabaseAuthUserRepository } from "./authUser.repository";

type AuthAnswer = {
  data?: unknown;
  error: { message: string; code?: string; status?: number } | null;
};

// A fake admin client: each auth.admin method records its arguments and answers with what the test gives.
function fakeClient(answers: {
  create?: AuthAnswer;
  invite?: AuthAnswer;
  remove?: AuthAnswer;
  getUser?: AuthAnswer;
}) {
  const calls: { method: string; args: unknown[] }[] = [];
  const answer =
    (method: string, given: AuthAnswer | undefined) =>
    async (...args: unknown[]) => {
      calls.push({ method, args });
      return given ?? { data: {}, error: null };
    };
  const client = {
    auth: {
      admin: {
        createUser: answer("createUser", answers.create),
        inviteUserByEmail: answer("inviteUserByEmail", answers.invite),
        deleteUser: answer("deleteUser", answers.remove),
        getUserById: answer("getUserById", answers.getUser),
      },
    },
  } as unknown as SupabaseClient<Database>;
  return { client: () => client, calls };
}

const email = "s3999001@rmit.edu.vn";

describe("SupabaseAuthUserRepository.create", () => {
  it("creates the auth user with the email only, no password, and returns its id", async () => {
    const { client, calls } = fakeClient({
      create: { data: { user: { id: "u2" } }, error: null },
    });
    await expect(new SupabaseAuthUserRepository(client).create(email)).resolves.toBe("u2");
    expect(calls).toEqual([{ method: "createUser", args: [{ email }] }]);
  });

  it("throws EmailTakenError when the email is already registered", async () => {
    const { client } = fakeClient({
      create: {
        data: { user: null },
        error: { message: "already registered", code: "email_exists" },
      },
    });
    await expect(new SupabaseAuthUserRepository(client).create(email)).rejects.toBeInstanceOf(
      EmailTakenError,
    );
  });

  it("throws a plain error for anything else", async () => {
    const { client } = fakeClient({
      create: { data: { user: null }, error: { message: "fetch failed" } },
    });
    await expect(new SupabaseAuthUserRepository(client).create(email)).rejects.toThrow(
      "auth.admin.createUser failed: fetch failed",
    );
  });
});

describe("SupabaseAuthUserRepository.sendInvitation and remove", () => {
  it("sends the invitation to the email", async () => {
    const { client, calls } = fakeClient({});
    await new SupabaseAuthUserRepository(client).sendInvitation(email);
    expect(calls).toEqual([{ method: "inviteUserByEmail", args: [email] }]);
  });

  it("throws a plain error when the invitation cannot be sent for another reason", async () => {
    const { client } = fakeClient({ invite: { error: { message: "smtp down", status: 500 } } });
    await expect(new SupabaseAuthUserRepository(client).sendInvitation(email)).rejects.toThrow(
      "auth.admin.inviteUserByEmail failed: smtp down",
    );
  });

  it("throws NotInvitableError when the person has accepted already (422 email_exists, #236)", async () => {
    const { client } = fakeClient({
      invite: { error: { message: "already registered", code: "email_exists", status: 422 } },
    });
    await expect(new SupabaseAuthUserRepository(client).sendInvitation(email)).rejects.toThrow(
      NotInvitableError,
    );
  });

  it("throws EmailRateLimitError when Auth sends no more emails for now (429)", async () => {
    const { client } = fakeClient({
      invite: {
        error: { message: "rate limit", code: "over_email_send_rate_limit", status: 429 },
      },
    });
    await expect(new SupabaseAuthUserRepository(client).sendInvitation(email)).rejects.toThrow(
      EmailRateLimitError,
    );
  });

  it("deletes the auth user by id, and throws when that fails", async () => {
    const ok = fakeClient({});
    await new SupabaseAuthUserRepository(ok.client).remove("u2");
    expect(ok.calls).toEqual([{ method: "deleteUser", args: ["u2"] }]);

    const failing = fakeClient({ remove: { error: { message: "not found" } } });
    await expect(new SupabaseAuthUserRepository(failing.client).remove("u2")).rejects.toThrow(
      "auth.admin.deleteUser failed: not found",
    );
  });
});

describe("SupabaseAuthUserRepository.lastSignInAt", () => {
  it("reads the auth user by id and returns when they last signed in", async () => {
    const { client, calls } = fakeClient({
      getUser: { data: { user: { last_sign_in_at: "2026-12-05T10:00:00Z" } }, error: null },
    });
    await expect(new SupabaseAuthUserRepository(client).lastSignInAt("u2")).resolves.toBe(
      "2026-12-05T10:00:00Z",
    );
    expect(calls).toEqual([{ method: "getUserById", args: ["u2"] }]);
  });

  it("returns null for someone who never signed in", async () => {
    const { client } = fakeClient({ getUser: { data: { user: {} }, error: null } });
    await expect(new SupabaseAuthUserRepository(client).lastSignInAt("u2")).resolves.toBeNull();
  });

  it("returns null when there is no such auth user", async () => {
    const { client } = fakeClient({
      getUser: { data: { user: null }, error: { message: "User not found", status: 404 } },
    });
    await expect(new SupabaseAuthUserRepository(client).lastSignInAt("u2")).resolves.toBeNull();
  });

  it("throws for any other failure", async () => {
    const { client } = fakeClient({
      getUser: { data: { user: null }, error: { message: "down", status: 500 } },
    });
    await expect(new SupabaseAuthUserRepository(client).lastSignInAt("u2")).rejects.toThrow(
      "auth.admin.getUserById failed: down",
    );
  });
});

describe("SupabaseAuthUserRepository.invitationAccepted (#236)", () => {
  it("is true when the email is confirmed", async () => {
    const { client, calls } = fakeClient({
      getUser: { data: { user: { email_confirmed_at: "2026-12-05T10:00:00Z" } }, error: null },
    });
    await expect(new SupabaseAuthUserRepository(client).invitationAccepted("u2")).resolves.toBe(
      true,
    );
    expect(calls).toEqual([{ method: "getUserById", args: ["u2"] }]);
  });

  it("is false for someone invited who never followed the link", async () => {
    const { client } = fakeClient({
      getUser: { data: { user: { email_confirmed_at: null } }, error: null },
    });
    await expect(new SupabaseAuthUserRepository(client).invitationAccepted("u2")).resolves.toBe(
      false,
    );
  });

  it("throws AccountNotFoundError when there is no such auth user", async () => {
    const { client } = fakeClient({
      getUser: { data: { user: null }, error: { message: "User not found", status: 404 } },
    });
    await expect(new SupabaseAuthUserRepository(client).invitationAccepted("u2")).rejects.toThrow(
      AccountNotFoundError,
    );
  });

  it("throws for any other failure", async () => {
    const { client } = fakeClient({
      getUser: { data: { user: null }, error: { message: "down", status: 500 } },
    });
    await expect(new SupabaseAuthUserRepository(client).invitationAccepted("u2")).rejects.toThrow(
      "auth.admin.getUserById failed: down",
    );
  });
});
