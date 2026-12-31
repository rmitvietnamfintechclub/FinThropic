import "server-only";
import type { AiSpendDto } from "@/contracts/admin.dto";

export interface AdminService {
  dashboard(): Promise<{ documents: number; failed: number; unansweredQuestions: number }>;
}

/** The spend in USD, added up in the database. */
export interface SpendRepository {
  /** Since `monthStart` (an ISO time), and over every message kept. */
  totals(monthStart: string): Promise<{ monthUsd: number; totalUsd: number }>;
}

export interface SpendService {
  /** The spend this month and since launch, against the budget. */
  current(): Promise<AiSpendDto>;
}
