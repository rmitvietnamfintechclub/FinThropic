import "server-only";
import type { AccountsService, ConsentRepository } from "../interfaces/accounts.interface";

// Service: the privacy notice (#108, AC1). The first acceptance is the one that counts, so the date we
// keep is when the person first agreed, and pressing Accept again changes nothing.
// No audit event: consent is not one of the sensitive actions of AC3, and the time itself is the record.
export class DefaultConsentService implements Pick<AccountsService, "recordConsent"> {
  constructor(
    private readonly consents: ConsentRepository,
    /** The clock, so tests can fix the time. */
    private readonly now: () => Date = () => new Date(),
  ) {}

  async recordConsent(userId: string): Promise<string> {
    // An earlier acceptance wins: the database keeps the first time and returns it (record_consent).
    const kept = await this.consents.recordFirst(userId, this.now().toISOString());
    // No profile: it vanished between withAuth and here (deleted mid-request). A 500 is right; there
    // is no one to record consent for.
    if (!kept) throw new Error("consent not saved: no profile for this user");
    return kept;
  }
}
