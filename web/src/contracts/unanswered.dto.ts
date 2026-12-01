import { z } from "zod";
import { pageOf } from "./paging";

// GET /api/unanswered. NOT AGREED AT ALL: no route or issue defines this screen, and
// docs/MODELS.md lets admins see monitoring numbers, not the text of a member's question. The
// Project Leader must decide before it is built for real. It never says who asked.

export const unansweredDtoSchema = z.object({
  id: z.uuid(),
  question: z.string().min(1),
  askedAt: z.iso.datetime(),
});

export const unansweredListDtoSchema = pageOf(unansweredDtoSchema);

export type UnansweredDto = z.infer<typeof unansweredDtoSchema>;
export type UnansweredListDto = z.infer<typeof unansweredListDtoSchema>;
