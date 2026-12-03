import "server-only";
import { profileReader } from "@/server/modules/accounts";
import { SupabaseSessionCookieRepository } from "./repositories/sessionCookie.repository";
import { SupabaseSessionRepository } from "./repositories/session.repository";
import { DefaultAuthService } from "./services/auth.service";
import { DefaultSessionRefresher } from "./services/sessionRefresh.service";

// The only door into the auth module. Other modules import from here, never from inner folders.
export type * from "./interfaces/auth.interface";
export { AuthError } from "./errors";

export const authService = new DefaultAuthService(new SupabaseSessionRepository(), profileReader);

/** Used by the proxy only: refreshes the session cookie before each page and API route. */
export const sessionRefresher = new DefaultSessionRefresher(new SupabaseSessionCookieRepository());
