import "server-only";

export const DASHBOARD_REFRESH_SECONDS = 60;

/** The AI budget for the pilot, in USD (ADR 0001). */
export const AI_BUDGET_USD = 30;

/** From this share of the budget on, every Admin sees a warning (PBI-053 AC4). */
export const AI_SPEND_WARNING_PERCENT = 70;

/** "This month" starts at midnight in Vietnam: UTC+7, with no daylight saving. */
export const CLUB_UTC_OFFSET_HOURS = 7;
