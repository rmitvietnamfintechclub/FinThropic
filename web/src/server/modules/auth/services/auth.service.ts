import "server-only";
import type { ProfileRepository } from "@/server/modules/accounts";
import { ROLES } from "../constants/auth.constants";
import { AuthError } from "../errors";
import type {
  AuthService,
  Role,
  Session,
  SessionRepository,
  SessionSource,
} from "../interfaces/auth.interface";
import { readBearerToken } from "../validators/bearer.validator";
import { readSessionCookie } from "../validators/sessionCookie.validator";

function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

// Service: the rules for who counts as signed in. Every "no" is null, never a half session (fail closed).
export class DefaultAuthService implements AuthService {
  constructor(
    private readonly sessions: SessionRepository,
    private readonly profiles: ProfileRepository,
  ) {}

  async getSession(request: SessionSource): Promise<Session | null> {
    // The browser sends the cookie; tests and scripts send a bearer token. Both are checked the same way.
    const accessToken = readBearerToken(request) ?? (await readSessionCookie(request));
    if (!accessToken) return null;

    const userId = await this.sessions.verifyAccessToken(accessToken);
    if (!userId) return null;

    // No profile means no account: an auth user made any other way (self sign-up) gets nothing.
    const profile = await this.profiles.findOwn(accessToken, userId);
    if (!profile) return null;
    // Checked on every request, not only at sign-in, so deactivation takes effect at once (AC3).
    if (profile.status !== "active") return null;
    // An unknown role in the database is refused, never guessed.
    if (!isRole(profile.role)) return null;

    return { userId, role: profile.role, accessToken };
  }

  async requireRole(request: SessionSource, allowed: Role[]): Promise<Session> {
    const session = await this.getSession(request);
    if (!session) throw new AuthError(401);
    if (!allowed.includes(session.role)) throw new AuthError(403);
    return session;
  }
}
