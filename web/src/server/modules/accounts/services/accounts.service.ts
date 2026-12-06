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
// The invitation email is last because it is the only step that cannot be taken back: once it is
// sent, the person has a link, so everything before it must already have worked. If the email itself
// fails, the account is still deleted; its `account.create` audit row stays (the log is append-only),
// and the Admin sees the error and tries again.
// Known gap: if Supabase sends the email but its answer never reaches us (a timeout), the account is
// still deleted, so the person holds a link to an account that is gone. The link then fails and the
// Admin creates the account again; nothing is left half-made.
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
      // Minimal version for #105. Full module: #134 (Backend 3).
      await this.audit.record({
        actorId,
        action: "account.create",
        target: userId,
        metadata: { role: input.role },
      });
      await this.authUsers.sendInvitation(input.email);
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
