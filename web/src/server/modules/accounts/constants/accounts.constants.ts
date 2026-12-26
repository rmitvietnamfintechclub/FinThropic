import "server-only";

export const ACCOUNT_STATUSES = ["active", "deactivated"] as const;

/** The private bucket of 20261224193307_avatars_bucket.sql. */
export const AVATARS_BUCKET = "avatars";

/** How long an import keeps creating accounts (#497). The route may run 60 s; the rest is for the last account and the answer. */
export const ROSTER_TIME_BUDGET_MS = 45_000;
