import "server-only";
import type { AuditService } from "@/server/modules/audit";
import { logger } from "@/server/utils/logger";
import type {
  ChangePasswordResult,
  OwnPasswordRepository,
  OwnPasswordService,
  SessionCookies,
} from "../interfaces/auth.interface";

// Service: the rules for changing your own password (#363). The current password is asked for, so an
// unlocked screen is not enough to take an account over. Every other session ends; this one stays.
export class DefaultOwnPasswordService implements OwnPasswordService {
  constructor(
    private readonly passwords: OwnPasswordRepository,
    private readonly audit: AuditService,
  ) {}

  async change(
    cookies: SessionCookies,
    userId: string,
    passwords: { currentPassword: string; newPassword: string },
  ): Promise<ChangePasswordResult> {
    if (!(await this.passwords.isCurrent(cookies, passwords.currentPassword))) {
      return "wrong_password";
    }
    // Written before the change, like every account action: no change can go unlogged.
    await this.audit.record({
      actorId: userId,
      action: "account.change_password",
      target: userId,
    });
    if ((await this.passwords.set(cookies, passwords.newPassword)) === "refused") return "refused";
    try {
      await this.passwords.endOtherSessions(cookies);
    } catch (error) {
      // The password is changed, which is what the person asked for. Report it, do not fail.
      logger.warn("could not end other sessions after a password change", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return "changed";
  }
}
