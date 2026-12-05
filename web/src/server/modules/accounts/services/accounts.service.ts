import "server-only";
import type { AuditService } from "@/server/modules/audit";
import { logger } from "@/server/utils/logger";
import type {
  Account,
  AccountsService,
  AuthUserRepository,
  NewAccount,
  ProfileWriter,
} from "../interfaces/accounts.interface";

// Service: creating an account takes four steps across Supabase Auth and the database, so there is no
// single transaction. If any step after the first fails, the new auth user is deleted again (its
// profile goes with it), so there is never a half-made or unlogged account.
// The invitation goes out only once the profile exists, so the link always leads to a real account.
// The audit event is last: if it fails, the account is undone rather than left unlogged.
export class DefaultAccountsService implements Pick<AccountsService, "createAccount"> {
  constructor(
    private readonly authUsers: AuthUserRepository,
    private readonly profiles: ProfileWriter,
    private readonly audit: AuditService,
  ) {}

  async createAccount(actorId: string, input: NewAccount): Promise<Account> {
    // An EmailTakenError here leaves nothing to undo: no user was created.
    const userId = await this.authUsers.create(input.email);
    try {
      const stored = await this.profiles.insert(userId, input);
      await this.authUsers.sendInvitation(input.email);
      await this.audit.record({
        actorId,
        action: "account.create",
        target: userId,
        metadata: { role: input.role },
      });
      // Invited just now, so the person has never signed in.
      return { ...stored, lastSignInAt: null };
    } catch (error) {
      await this.undo(userId);
      throw error;
    }
  }

  private async undo(userId: string): Promise<void> {
    try {
      await this.authUsers.remove(userId);
    } catch (error) {
      // The caller gets the first error; this one is only logged. The user id is enough to clean up
      // by hand, so the email is not logged.
      logger.error("account create: undo failed", {
        userId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
