import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { getEnv } from "@/server/config/env";
import { createCookieClient, createUserClient } from "@/server/config/supabase";
import { sessionCookieOptions } from "../constants/auth.constants";
import type { OwnPasswordRepository, SessionCookies } from "../interfaces/auth.interface";
import { authErrorText, isAuthRefusal, isPasswordRefusal } from "./authErrors";

// Repository: Supabase Auth for a signed-in person who changes their password (#363).
export class SupabaseOwnPasswordRepository implements OwnPasswordRepository {
  constructor(
    private readonly cookieClient: (cookies: SessionCookies) => SupabaseClient<Database> = (
      cookies,
    ) => createCookieClient(cookies, sessionCookieOptions(getEnv().NODE_ENV === "production")),
    private readonly client: () => SupabaseClient<Database> = () => createUserClient(),
  ) {}

  async isCurrent(cookies: SessionCookies, password: string): Promise<boolean> {
    const { data, error } = await this.cookieClient(cookies).auth.getUser();
    if (error) throw new Error(`account read failed: ${authErrorText(error)}`);
    if (!data.user.email) throw new Error("account read failed: the account has no email");

    // Auth checks a password only by signing in. This client keeps that session in memory, so the
    // person's own cookie is untouched, and the session is ended again at once.
    const check = this.client();
    const { error: refused } = await check.auth.signInWithPassword({
      email: data.user.email,
      password,
    });
    if (refused) {
      if (isAuthRefusal(refused)) return false;
      throw new Error(`password check failed: ${authErrorText(refused)}`);
    }
    // `set` ends every other session too, so a failure here leaves nothing behind.
    await check.auth.signOut({ scope: "local" });
    return true;
  }

  async set(cookies: SessionCookies, password: string): Promise<"set" | "refused"> {
    // Through the person's own session: Auth keeps the session that changes the password.
    const { auth } = this.cookieClient(cookies);
    const { error } = await auth.updateUser({ password });
    if (error) {
      if (isPasswordRefusal(error)) return "refused";
      throw new Error(`password update failed: ${authErrorText(error)}`);
    }
    return "set";
  }

  async endOtherSessions(cookies: SessionCookies): Promise<void> {
    const { error } = await this.cookieClient(cookies).auth.signOut({ scope: "others" });
    if (error) throw new Error(`sign-out failed: ${authErrorText(error)}`);
  }
}
