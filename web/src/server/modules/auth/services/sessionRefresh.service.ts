import "server-only";
import { logger } from "@/server/utils/logger";
import { SESSION_COOKIE } from "../constants/auth.constants";
import type {
  SessionCookieRepository,
  SessionCookies,
  SessionRefresher,
} from "../interfaces/auth.interface";

/**
 * How long a page waits for a refresh. supabase-js retries an unreachable Auth for up to 30 s, and
 * the proxy runs before every page and API route, so without this an outage would hang them all.
 */
const REFRESH_TIME_LIMIT_MS = 3000;

function isSessionCookie({ name, value }: { name: string; value: string }): boolean {
  return value !== "" && (name === SESSION_COOKIE || name.startsWith(`${SESSION_COOKIE}.`));
}

// Service: keeps the session cookie fresh before each page and API route (#107).
// Access tokens last an hour. Server Components cannot write cookies, so the refresh happens in the
// proxy, which runs first and can write them on both the request and the response.
export class DefaultSessionRefresher implements SessionRefresher {
  constructor(
    private readonly repository: Pick<SessionCookieRepository, "refresh">,
    private readonly timeLimitMs = REFRESH_TIME_LIMIT_MS,
  ) {}

  async refresh(cookies: SessionCookies): Promise<void> {
    // No session cookie (or an empty one): nothing to refresh, and no Supabase client is made.
    if (!cookies.getAll().some(isSessionCookie)) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    const late = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        timedOut = true;
        resolve();
      }, this.timeLimitMs);
    });
    // Once the time is up, the response may already be gone: cookies arriving later are dropped
    // rather than written to a response that has been sent.
    const guarded: SessionCookies = {
      getAll: () => cookies.getAll(),
      setAll: (written, headers) => {
        if (!timedOut) cookies.setAll(written, headers);
      },
    };

    try {
      await Promise.race([this.repository.refresh(guarded), late]);
      if (timedOut) logger.warn("session refresh timed out", { timeLimitMs: this.timeLimitMs });
    } catch (error) {
      // Never let a refresh break a page. The request goes on with the old cookie: if its token has
      // expired, withAuth answers 401, as for any expired session. No token or cookie is logged.
      logger.warn("session refresh failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      clearTimeout(timer);
    }
  }
}
