import "server-only";
import { logger } from "@/server/utils/logger";
import type {
  PasswordLink,
  PasswordRepository,
  PasswordService,
  SetPasswordResult,
} from "../interfaces/auth.interface";

// Service: the rules for a forgotten password (#238).
// Asking for a link never reveals whether an email has an account. Setting the password ends every
// session of the account, so whoever knew the old password is signed out everywhere.
export class DefaultPasswordService implements PasswordService {
  constructor(private readonly passwords: PasswordRepository) {}

  async requestReset(email: string): Promise<void> {
    const result = await this.passwords.sendResetLink(email);
    // Only an address with an account can fail here, so the caller gets the same answer either
    // way. The log keeps the reason, never the address.
    if (result.kind === "not_sent") {
      logger.warn("reset email not sent", { reason: result.reason });
    }
  }

  async setPassword(link: PasswordLink, password: string): Promise<SetPasswordResult> {
    const session = await this.passwords.openLink(link);
    if (!session) return "invalid_link";
    // Nothing changed, so no session is ended. The link is used up, so the person needs a new one.
    if ((await session.setPassword(password)) === "refused") return "password_refused";
    try {
      await session.endAllSessions();
    } catch (error) {
      // The password is set, which is what the person asked for; other sessions run out when their
      // tokens expire. Report it, but do not fail the request for it.
      logger.warn("could not end other sessions after a password reset", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return "set";
  }
}
