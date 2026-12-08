import "server-only";
import type { ProfileRepository, StoredProfile } from "@/server/modules/accounts";
import { logger } from "@/server/utils/logger";
import { ROLES } from "../constants/auth.constants";
import type {
  Role,
  SessionCookieRepository,
  SessionCookies,
  SignInResult,
  SignInService,
} from "../interfaces/auth.interface";

function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

// Service: the rules for signing in and out (#107).
// Supabase Auth checks the password; the profile decides whether the account may be used. The same
// profile rules as getSession, so nobody gets a session cookie that every route would then refuse.
export class DefaultSignInService implements SignInService {
  constructor(
    private readonly sessions: SessionCookieRepository,
    private readonly profiles: ProfileRepository,
  ) {}

  async signIn(
    cookies: SessionCookies,
    credentials: { email: string; password: string },
  ): Promise<SignInResult> {
    const signedIn = await this.sessions.signIn(cookies, credentials);
    if (!signedIn) return { kind: "refused" };

    let profile: StoredProfile | null;
    try {
      profile = await this.profiles.findOwn(signedIn.accessToken, signedIn.userId);
    } catch (error) {
      // The request fails (500), so end the session it opened rather than leave it live at Auth.
      await this.endSession(cookies);
      throw error;
    }
    // Only now is it safe to say "deactivated": the password was right, so this reveals nothing
    // about which emails have accounts. No profile (a self sign-up) or an unknown role looks the
    // same as a wrong password.
    const result: SignInResult =
      !profile || !isRole(profile.role)
        ? { kind: "refused" }
        : profile.status !== "active"
          ? { kind: "deactivated" }
          : { kind: "signed_in", role: profile.role };

    // Supabase already wrote a session cookie. For any "no", end that session at once, so neither
    // the cookie nor its refresh token outlives this request.
    if (result.kind !== "signed_in") await this.endSession(cookies);
    return result;
  }

  async signOut(cookies: SessionCookies): Promise<void> {
    await this.endSession(cookies);
  }

  private async endSession(cookies: SessionCookies): Promise<void> {
    try {
      await this.sessions.signOut(cookies);
    } catch (error) {
      // The cookie is removed before Auth is asked to revoke the session, so this device is signed
      // out either way; only the revoke failed. Report it, but do not fail the request for it.
      logger.warn("could not revoke a session at sign-out", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
