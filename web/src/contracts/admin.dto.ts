import { z } from "zod";

// The Admin's figures (PBI-036, PBI-053). docs/ENDPOINTS.md has the routes.

/**
 * GET /api/admin/ai-spend (#559): what the AI has cost against the USD 30 budget (ADR 0001).
 * Amounts are in USD. `usedPercent` is rounded to one decimal; `warning` is true from 70% on
 * (PBI-053 AC4), decided on the exact amount, not the rounded one.
 */
export const aiSpendDtoSchema = z.object({
  /** Since `monthStart`, the first day of this month in Vietnam (UTC+7). */
  monthUsd: z.number().nonnegative(),
  /** Since launch, over the messages still kept: a deleted conversation takes its cost with it. */
  totalUsd: z.number().nonnegative(),
  budgetUsd: z.number().positive(),
  usedPercent: z.number().nonnegative(),
  warning: z.boolean(),
  monthStart: z.iso.datetime({ offset: true }),
});

export type AiSpendDto = z.infer<typeof aiSpendDtoSchema>;
