import "server-only";
import type { UserRoleDto } from "@/contracts/accounts.dto";
import type { AuditService } from "@/server/modules/audit";
import { logger } from "@/server/utils/logger";
import { AccountNotFoundError, NotAdminError, NotInvitableError, OwnAccountError } from "../errors";
import type {
  Account,
  AccountReader,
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
export class DefaultAccountsService implements Pick<
  AccountsService,
  "createAccount" | "deactivateAccount" | "reactivateAccount" | "changeRole" | "resendInvitation"
> {
  constructor(
    private readonly authUsers: AuthUserRepository,
    private readonly profiles: ProfileWriter,
    private readonly audit: AuditService,
    private readonly accounts: AccountReader,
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

  // Deactivating (#106): the status change and the end of the person's sessions happen together in one
  // database function (migration 20261208095705_deactivate_account.sql), which also re-checks, under a
  // row lock, that the actor is still an active Admin. This method decides what to check first and when to log.
  async deactivateAccount(actorId: string, userId: string): Promise<Account> {
    // Refusals that need no change come first, so a refused request leaves no audit row.
    if (actorId === userId) throw new OwnAccountError();
    // Both reads before any change: if one fails, nothing has happened yet.
    const [target, lastSignInAt] = await Promise.all([
      this.accounts.findById(userId),
      this.authUsers.lastSignInAt(userId),
    ]);
    if (!target) throw new AccountNotFoundError();

    // Logged before the change, so a deactivation is never missing from the log. If the function
    // then fails, the row stays for an attempt that did not happen (the trade-off of #294).
    // Already deactivated: nothing new to log; the function still ends any session made since.
    if (target.status !== "deactivated") {
      // Minimal version for #105. Full module: #134 (Backend 3).
      await this.audit.record({
        actorId,
        action: "account.deactivate",
        target: userId,
        metadata: { role: target.role },
      });
    }

    const outcome = await this.profiles.deactivate(userId, actorId);
    switch (outcome) {
      case "deactivated":
      case "already_deactivated":
        return { ...target, status: "deactivated", lastSignInAt };
      case "not_found":
        // The account went between the read and the change.
        throw new AccountNotFoundError();
      case "not_admin":
        // Another Admin deactivated this one a moment ago (two Admins at once).
        throw new NotAdminError();
      case "own_account":
        // Checked above already; kept so every answer of the function is handled.
        throw new OwnAccountError();
    }
  }

  // Reactivating (#237), in the order of deactivateAccount: refusals, audit event, change. The person
  // signs in again with their old password and gets no email: deactivating ended their sessions and
  // changed the status, which is all that sign-in checks. Those sessions stay ended.
  // Nothing re-checks the Admin under a lock here, as deactivating does: this only adds an active
  // person, so it can never leave the club without an Admin. getSession has just read the Admin's status.
  async reactivateAccount(actorId: string, userId: string): Promise<Account> {
    if (actorId === userId) throw new OwnAccountError();
    const [target, lastSignInAt] = await Promise.all([
      this.accounts.findById(userId),
      this.authUsers.lastSignInAt(userId),
    ]);
    if (!target) throw new AccountNotFoundError();
    // Nothing to change, nothing to log.
    if (target.status === "active") return { ...target, lastSignInAt };

    await this.audit.record({
      actorId,
      action: "account.reactivate",
      target: userId,
      metadata: { role: target.role },
    });
    await this.profiles.reactivate(userId);
    return { ...target, status: "active", lastSignInAt };
  }

  // Changing a role (#496), in the order of deactivateAccount: refusals, audit event, change.
  async changeRole(actorId: string, userId: string, role: UserRoleDto): Promise<Account> {
    if (actorId === userId) throw new OwnAccountError();
    const [target, lastSignInAt] = await Promise.all([
      this.accounts.findById(userId),
      this.authUsers.lastSignInAt(userId),
    ]);
    if (!target) throw new AccountNotFoundError();
    // Nothing to change, nothing to log.
    if (target.role === role) return { ...target, lastSignInAt };

    await this.audit.record({
      actorId,
      action: "account.change_role",
      target: userId,
      metadata: { from: target.role, to: role },
    });

    const outcome = await this.profiles.changeRole(userId, role, actorId);
    switch (outcome) {
      case "changed":
        return { ...target, role, lastSignInAt };
      case "not_found":
        throw new AccountNotFoundError();
      case "not_admin":
        throw new NotAdminError();
      case "own_account":
        throw new OwnAccountError();
    }
  }

  // Resending an invitation (#236): for someone whose link expired before they set a password.
  // Accounts are never deleted, so creating the account again is no way out.
  async resendInvitation(actorId: string, userId: string): Promise<void> {
    // Refusals first, so a refused request leaves no audit row. Both reads before any change.
    const [target, accepted] = await Promise.all([
      this.accounts.findById(userId),
      // Throws AccountNotFoundError when there is no auth user: the same answer as no profile.
      this.authUsers.invitationAccepted(userId),
    ]);
    if (!target) throw new AccountNotFoundError();
    // A deactivated account must not get a link that sets its password. An accepted one has a
    // password already, and Supabase would refuse anyway.
    if (target.status !== "active" || accepted) throw new NotInvitableError();

    // Logged before the email, as in createAccount: the email is the step that cannot be taken back,
    // so the log never misses a sent link. If sending then fails, the row stays for an attempt that
    // sent nothing (the trade-off of #294). The target is the user id, never the email (#372).
    await this.audit.record({ actorId, action: "account.resend_invitation", target: userId });
    // To the address the account was created with, read from its profile.
    await this.authUsers.sendInvitation(target.email);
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
