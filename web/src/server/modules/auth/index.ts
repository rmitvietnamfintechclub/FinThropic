import "server-only";
import { profileReader } from "@/server/modules/accounts";
import { auditService } from "@/server/modules/audit";
import { createAuthController } from "./controllers/auth.controller";
import { createOwnPasswordController } from "./controllers/ownPassword.controller";
import { createPasswordController } from "./controllers/password.controller";
import { SupabaseOwnPasswordRepository } from "./repositories/ownPassword.repository";
import { SupabasePasswordRepository } from "./repositories/password.repository";
import { SupabaseSessionCookieRepository } from "./repositories/sessionCookie.repository";
import { SupabaseSessionRepository } from "./repositories/session.repository";
import { DefaultAuthService } from "./services/auth.service";
import { DefaultOwnPasswordService } from "./services/ownPassword.service";
import { DefaultPasswordService } from "./services/password.service";
import { DefaultSignInService } from "./services/signIn.service";
import { DefaultSessionRefresher } from "./services/sessionRefresh.service";

// The only door into the auth module. Other modules import from here, never from inner folders.
export type * from "./interfaces/auth.interface";
export {
  CHANGE_PASSWORD_LIMIT,
  FORGOT_PASSWORD_LIMITS,
  SET_PASSWORD_LIMITS,
  SIGN_IN_LIMITS,
} from "./constants/auth.constants";
/** The route-group layouts (#126): where a page request goes instead, or null to show the page. */
export { homeFor, pageRedirect } from "./services/pageAccess.service";
/** The proxy only (#126): the cookie-only check that turns guests away before a page renders. */
export { hasSessionCookie } from "./validators/sessionCookie.validator";

export const authService = new DefaultAuthService(new SupabaseSessionRepository(), profileReader);

const sessionCookies = new SupabaseSessionCookieRepository();

/** Used by the proxy only: refreshes the session cookie before each page and API route. */
export const sessionRefresher = new DefaultSessionRefresher(sessionCookies);

/** POST /api/auth/sign-in and POST /api/auth/sign-out. */
export const authController = createAuthController(
  new DefaultSignInService(sessionCookies, profileReader),
);

/** POST /api/auth/forgot-password and POST /api/auth/set-password (#238). */
export const passwordController = createPasswordController(
  new DefaultPasswordService(new SupabasePasswordRepository()),
);

/** POST /api/account/password (#363). */
export const ownPasswordController = createOwnPasswordController(
  new DefaultOwnPasswordService(new SupabaseOwnPasswordRepository(), auditService),
);
