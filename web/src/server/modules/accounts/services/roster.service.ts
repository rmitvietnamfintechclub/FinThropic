import "server-only";
import type { RosterRowDto } from "@/contracts/accounts.dto";
import { logger } from "@/server/utils/logger";
import { ROSTER_TIME_BUDGET_MS } from "../constants/accounts.constants";
import { EmailRateLimitError, EmailTakenError, RosterColumnsError } from "../errors";
import type {
  AccountsService,
  ExistingEmailReader,
  RosterResult,
  RosterService,
} from "../interfaces/accounts.interface";
import { readRosterFile, type RosterLine } from "./rosterFile";

const AGAIN = "Import the same file again later to continue.";

// Service: the roster import (#497). Each new line becomes an account exactly as POST /api/users makes
// one, one at a time, so a stop halfway leaves whole accounts only. Importing the same file again
// continues, because the lines already done are then "existing".
export class DefaultRosterService implements RosterService {
  constructor(
    private readonly accounts: Pick<AccountsService, "createAccount">,
    private readonly emails: ExistingEmailReader,
    private readonly now: () => number = Date.now,
  ) {}

  async preview(csv: string): Promise<RosterRowDto[]> {
    return (await this.read(csv)).map(({ row }) => row);
  }

  async save(actorId: string, csv: string): Promise<RosterResult> {
    const deadline = this.now() + ROSTER_TIME_BUDGET_MS;
    // Read again: the browser's preview is never trusted.
    const lines = await this.read(csv);
    const result: RosterResult = { created: 0, existing: 0, invalid: [] };
    /** Why the lines from here on are not created. */
    let stopped: string | null = null;
    for (const { row, account } of lines) {
      if (row.state === "existing") result.existing += 1;
      if (!account || row.state === "existing") {
        if (row.state === "invalid") result.invalid.push(row);
        continue;
      }
      if (!stopped && this.now() > deadline) stopped = `Not enough time. ${AGAIN}`;
      if (!stopped) {
        try {
          await this.accounts.createAccount(actorId, account);
          result.created += 1;
          continue;
        } catch (error) {
          if (error instanceof EmailTakenError) {
            // Someone else made this account since the read above.
            result.existing += 1;
            continue;
          }
          if (error instanceof EmailRateLimitError) {
            stopped = `No more invitation emails can be sent for now. ${AGAIN}`;
          } else {
            // Answer with what was done instead of a 500 that hides it. The line, never the email.
            logger.error("roster import stopped", {
              line: row.line,
              error: error instanceof Error ? error.message : String(error),
            });
            stopped = `Something went wrong. ${AGAIN}`;
          }
        }
      }
      result.invalid.push({ ...row, state: "invalid", reason: stopped });
    }
    return result;
  }

  private async read(csv: string): Promise<RosterLine[]> {
    const lines = readRosterFile(csv);
    if (!lines) throw new RosterColumnsError();
    const taken = await this.emails.findExisting(
      lines.flatMap(({ account }) => (account ? [account.email] : [])),
    );
    return lines.map((line) =>
      line.account && taken.has(line.account.email)
        ? { ...line, row: { ...line.row, state: "existing" } }
        : line,
    );
  }
}
