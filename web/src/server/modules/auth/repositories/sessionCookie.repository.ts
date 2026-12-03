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

// Repository: lets Supabase Auth read the session cookie and refresh it.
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
}
