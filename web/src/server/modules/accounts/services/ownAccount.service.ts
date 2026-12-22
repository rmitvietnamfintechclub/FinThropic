import "server-only";
import type {
  OwnAccountRepository,
  OwnAccountService,
  StoredOwnAccount,
} from "../interfaces/accounts.interface";

// Service: the signed-in person's own account (#364). Only the name can change here; the email, role
// and status belong to an Admin.
// No audit event: a person changing their own display name is not one of the sensitive actions.
export class DefaultOwnAccountService implements OwnAccountService {
  constructor(private readonly accounts: OwnAccountRepository) {}

  async read(accessToken: string, userId: string): Promise<StoredOwnAccount> {
    const account = await this.accounts.read(accessToken, userId);
    // No profile: it vanished between withAuth and here (deleted mid-request). A 500 is right.
    if (!account) throw new Error("own account not found: no profile for this user");
    return account;
  }

  async rename(accessToken: string, userId: string, name: string): Promise<StoredOwnAccount> {
    const renamed = await this.accounts.rename(userId, name);
    if (!renamed) throw new Error("own account not renamed: no profile for this user");
    // Read back what was saved, so the reply is what the next GET answers.
    return this.read(accessToken, userId);
  }
}
