import "server-only";
import { profileReader } from "@/server/modules/accounts";
import { createAuthController } from "./controllers/auth.controller";
import { SupabaseSessionCookieRepository } from "./repositories/sessionCookie.repository";
import { SupabaseSessionRepository } from "./repositories/session.repository";
import { DefaultAuthService } from "./services/auth.service";
import { DefaultSignInService } from "./services/signIn.service";
import { DefaultSessionRefresher } from "./services/sessionRefresh.service";

// The only door into the auth module. Other modules import from here, never from inner folders.
export type * from "./interfaces/auth.interface";
export { AuthError } from "./errors";
export { SIGN_IN_LIMITS } from "./constants/auth.constants";
/** The route-group layouts (#126): where a page request goes instead, or null to show the page. */
export { homeFor, pageRedirect } from "./services/pageAccess.service";

export const authService = new DefaultAuthService(new SupabaseSessionRepository(), profileReader);

const sessionCookies = new SupabaseSessionCookieRepository();

/** Used by the proxy only: refreshes the session cookie before each page and API route. */
export const sessionRefresher = new DefaultSessionRefresher(sessionCookies);

/** POST /api/auth/sign-in and POST /api/auth/sign-out. */
export const authController = createAuthController(
  new DefaultSignInService(sessionCookies, profileReader),
);
