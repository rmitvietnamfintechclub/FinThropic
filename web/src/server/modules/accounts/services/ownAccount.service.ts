import "server-only";
import { logger } from "@/server/utils/logger";
import type {
  Avatar,
  AvatarRepository,
  OwnAccount,
  OwnAccountRepository,
  OwnAccountService,
} from "../interfaces/accounts.interface";

// Service: the signed-in person's own account (#364) and picture (#365). Only those two can change
// here; the email, role and status belong to an Admin.
// No audit event: a person changing their own name or picture is not one of the sensitive actions.
export class DefaultOwnAccountService implements OwnAccountService {
  constructor(
    private readonly accounts: OwnAccountRepository,
    private readonly avatars: AvatarRepository,
  ) {}

  async read(accessToken: string, userId: string): Promise<OwnAccount> {
    const [account, avatarUrl] = await Promise.all([
      this.accounts.read(accessToken, userId),
      this.avatarUrl(accessToken, userId),
    ]);
    // No profile: it vanished between withAuth and here (deleted mid-request). A 500 is right.
    if (!account) throw new Error("own account not found: no profile for this user");
    return { ...account, avatarUrl };
  }

  async rename(accessToken: string, userId: string, name: string): Promise<OwnAccount> {
    const renamed = await this.accounts.rename(userId, name);
    if (!renamed) throw new Error("own account not renamed: no profile for this user");
    // Read back what was saved, so the reply is what the next GET answers.
    return this.read(accessToken, userId);
  }

  async saveAvatar(accessToken: string, userId: string, avatar: Avatar): Promise<OwnAccount> {
    await this.avatars.save(accessToken, userId, avatar);
    return this.read(accessToken, userId);
  }

  async removeAvatar(accessToken: string, userId: string): Promise<OwnAccount> {
    await this.avatars.remove(accessToken, userId);
    return this.read(accessToken, userId);
  }

  readAvatar(accessToken: string, userId: string) {
    return this.avatars.read(accessToken, userId);
  }

  /**
   * Where the browser gets the picture. The time it was saved is in the address, so a new picture has
   * a new address and the screen loads it. Without an answer from Storage the account still opens,
   * with the initials: the name and email matter more than the picture.
   */
  private async avatarUrl(accessToken: string, userId: string): Promise<string | null> {
    try {
      const savedAt = await this.avatars.savedAt(accessToken, userId);
      return savedAt && `/api/account/avatar/${userId}?v=${Date.parse(savedAt)}`;
    } catch (error) {
      logger.warn("own account shown without its picture", {
        reason: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }
}
