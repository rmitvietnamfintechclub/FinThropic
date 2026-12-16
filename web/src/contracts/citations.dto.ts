import { z } from "zod";

// GET /api/citations/:id (#112; the text around the passage, #408). The server checks the reader's
// level again on every call. docs/ENDPOINTS.md describes the fields; a signed file URL is still open.

const placeSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("pdf"), page: z.int().positive() }),
  z.object({ type: z.literal("docx"), section: z.string().min(1) }),
  z.object({ type: z.literal("xlsx"), sheet: z.string().min(1), row: z.int().positive() }),
  z.object({ type: z.literal("csv"), row: z.int().positive() }),
]);

const contextSchema = z
  .object({
    text: z.string().min(1),
    passageStart: z.int().nonnegative(),
    passageEnd: z.int().positive(),
  })
  .refine(
    (context) =>
      context.passageStart < context.passageEnd && context.passageEnd <= context.text.length,
    { message: "the passage must lie inside the context text" },
  );

export const citationSourceDtoSchema = z.discriminatedUnion("available", [
  // Refused or deleted: nothing else is sent, never a name or a place.
  z.object({ available: z.literal(false) }),
  z.object({
    available: z.literal(true),
    documentName: z.string().min(1),
    place: placeSchema,
    passage: z.string().min(1),
    // The text of the passage's page, section or sheet block, and where the passage sits in it
    // (#408), so the source panel can highlight it in place. UTF-16 offsets, as String.slice counts:
    // `context.text.slice(passageStart, passageEnd)` is the highlighted part. Left out when the
    // surrounding text cannot be read; the panel then shows `passage` alone.
    context: contextSchema.optional(),
  }),
]);

export type CitationSourceDto = z.infer<typeof citationSourceDtoSchema>;
export type CitationPlaceDto = z.infer<typeof placeSchema>;
export type CitationContextDto = z.infer<typeof contextSchema>;
