import { z } from "zod";

// GET /api/citations/:id (planned, #112). The response shape is open in docs/ENDPOINTS.md (page
// text, signed URL or both); this PROPOSAL carries the cited passage. The server checks the
// reader's level again on every call.

const placeSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("pdf"), page: z.int().positive() }),
  z.object({ type: z.literal("docx"), section: z.string().min(1) }),
  z.object({ type: z.literal("xlsx"), sheet: z.string().min(1), row: z.int().positive() }),
  z.object({ type: z.literal("csv"), row: z.int().positive() }),
]);

export const citationSourceDtoSchema = z.discriminatedUnion("available", [
  // Refused or deleted: nothing else is sent, never a name or a place.
  z.object({ available: z.literal(false) }),
  z.object({
    available: z.literal(true),
    documentName: z.string().min(1),
    place: placeSchema,
    passage: z.string().min(1),
  }),
]);

export type CitationSourceDto = z.infer<typeof citationSourceDtoSchema>;
export type CitationPlaceDto = z.infer<typeof placeSchema>;
