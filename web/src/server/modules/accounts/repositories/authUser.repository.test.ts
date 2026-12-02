import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/server/config/database.types";
import { EmailTakenError } from "../errors";
import { SupabaseAuthUserRepository } from "./authUser.repository";

type AuthAnswer = { data?: unknown; error: { message: string; code?: string } | null };

// A fake admin client: each auth.admin method records its arguments and answers with what the test gives.
function fakeClient(answers: { create?: AuthAnswer; invite?: AuthAnswer; remove?: AuthAnswer }) {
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

  it("throws when the invitation cannot be sent (for example the email rate limit)", async () => {
    const { client } = fakeClient({ invite: { error: { message: "rate limit exceeded" } } });
    await expect(new SupabaseAuthUserRepository(client).sendInvitation(email)).rejects.toThrow(
      "auth.admin.inviteUserByEmail failed: rate limit exceeded",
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
