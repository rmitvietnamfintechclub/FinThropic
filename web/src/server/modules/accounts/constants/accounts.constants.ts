import "server-only";

export const ACCOUNT_STATUSES = ["active", "deactivated"] as const;

/** How long an import keeps creating accounts (#497). The route may run 60 s; the rest is for the last account and the answer. */
export const ROSTER_TIME_BUDGET_MS = 45_000;
