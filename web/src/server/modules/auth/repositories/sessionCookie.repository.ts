import "server-only";
import { isAuthRetryableFetchError, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { getEnv } from "@/server/config/env";
import { createCookieClient } from "@/server/config/supabase";
import { sessionCookieOptions } from "../constants/auth.constants";
import type { SessionCookieRepository, SessionCookies } from "../interfaces/auth.interface";

type CookieClientFactory = (cookies: SessionCookies) => SupabaseClient<Database>;

const realClient: CookieClientFactory = (cookies) =>
  createCookieClient(cookies, sessionCookieOptions(getEnv().NODE_ENV === "production"));

/** Auth said no to the email and password: a 4xx other than 429. 429 is Auth throttling us. */
function isRefusal(error: { status?: number }): boolean {
  const status = error.status ?? 0;
  return status >= 400 && status < 500 && status !== 429;
}

// Repository: Supabase Auth with the session kept in the cookie: sign in, refresh, sign out.
export class SupabaseSessionCookieRepository implements SessionCookieRepository {
  constructor(private readonly client: CookieClientFactory = realClient) {}

  async refresh(cookies: SessionCookies): Promise<void> {
    // auth.getSession() reads the cookie without asking Auth, unless the access token has expired or
    // expires within 90 seconds: then it trades the refresh token for new tokens and writes them
    // through cookies.setAll before it returns. Its answer is not checked here and is never trusted
    // to say who someone is; withAuth asks Auth itself (auth.getUser) on every request.
    const { error } = await this.client(cookies).auth.getSession();
    // A refresh token Auth refuses (used, revoked, expired) is the person being signed out, not a
    // fault: supabase-js has already cleared the cookies through setAll. Only a retryable failure
    // (the network, or Auth down) keeps the old cookie, and that one is ours to report.
    if (error && isAuthRetryableFetchError(error)) {
      throw new Error(`session refresh failed: ${error.message}`);
    }
  }

  async signIn(
    cookies: SessionCookies,
    credentials: { email: string; password: string },
  ): Promise<{ userId: string; accessToken: string } | null> {
    // On success supabase-js writes the session through cookies.setAll before this returns.
    const { data, error } = await this.client(cookies).auth.signInWithPassword(credentials);
    if (error) {
      // Supabase says "invalid_credentials" for both a wrong password and an unknown email, and the
      // caller turns every refusal into the same 401, so nothing here tells them apart.
      if (isRefusal(error)) return null;
      throw new Error(
        `sign-in failed: ${error.status ?? "no status"} ${error.code ?? error.message}`,
      );
    }
    if (!data.session) throw new Error("sign-in failed: Auth answered without a session");
    return { userId: data.session.user.id, accessToken: data.session.access_token };
  }

  async signOut(cookies: SessionCookies): Promise<void> {
    // "local" ends only this device's session. supabase-js removes the cookie first, then asks Auth to
    // revoke the refresh token, so the cookie is gone even if that call fails.
    const { error } = await this.client(cookies).auth.signOut({ scope: "local" });
    if (error) throw new Error(`sign-out failed: ${error.message}`);
  }
}
