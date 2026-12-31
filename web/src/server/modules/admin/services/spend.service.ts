import "server-only";
import type { AiSpendDto } from "@/contracts/admin.dto";
import {
  AI_BUDGET_USD,
  AI_SPEND_WARNING_PERCENT,
  CLUB_UTC_OFFSET_HOURS,
} from "../constants/admin.constants";
import type { SpendRepository, SpendService } from "../interfaces/admin.interface";

const HOUR_MS = 3_600_000;

/** Midnight on the first day of the month that `now` is in, in Vietnam, as an ISO time. */
export function monthStartInVietnam(now: Date): string {
  const local = new Date(now.getTime() + CLUB_UTC_OFFSET_HOURS * HOUR_MS);
  const start = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1);
  return new Date(start - CLUB_UTC_OFFSET_HOURS * HOUR_MS).toISOString();
}

// Service: the AI spend against the budget (PBI-053 AC3, AC4; #559).
export class DefaultSpendService implements SpendService {
  constructor(
    private readonly repository: SpendRepository,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async current(): Promise<AiSpendDto> {
    const monthStart = monthStartInVietnam(this.now());
    const { monthUsd, totalUsd } = await this.repository.totals(monthStart);
    return {
      monthUsd,
      totalUsd,
      budgetUsd: AI_BUDGET_USD,
      // Multiplied before dividing: 21 * 100 / 30 is exactly 70, 21 / 30 * 100 is not.
      usedPercent: Math.round((totalUsd * 1000) / AI_BUDGET_USD) / 10,
      warning: totalUsd * 100 >= AI_SPEND_WARNING_PERCENT * AI_BUDGET_USD,
      monthStart,
    };
  }
}
