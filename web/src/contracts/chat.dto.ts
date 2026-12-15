import { z } from "zod";

// Wire contract for POST /api/chat (PBI-004.5 backend, PBI-005.2 frontend). One definition for both
// sides: the backend validator parses the request and types the response with it, the frontend
// service builds the request and parses the response with it. Rules for this folder: import only
// zod and other contracts (docs/adr/0011).

/** Longest question accepted, in characters. Keeps the prompt and its cost bounded. */
export const CHAT_QUESTION_MAX_LENGTH = 1000;

// Request --------------------------------------------------------------------

export const chatRequestDtoSchema = z.object({
  /** Surrounding spaces are removed first, so "   " counts as empty and is rejected. */
  question: z.string().trim().min(1).max(CHAT_QUESTION_MAX_LENGTH),
  /** Omitted for the first question of a new conversation. */
  conversationId: z.uuid().optional(),
});

export type ChatRequestDto = z.infer<typeof chatRequestDtoSchema>;

// Response -------------------------------------------------------------------

export const chatCitationDtoSchema = z
  .object({
    /** The [n] marker in `text` that this citation resolves, so the screen can link them. */
    number: z.int().positive(),
    /** The chunk the fact came from; PBI-010 and PBI-019 open and re-check it by this id. */
    chunkId: z.uuid(),
    documentName: z.string().min(1),
    /**
     * PDF page (from 1). Null for files without pages (DOCX, XLSX, CSV), as the real route sends
     * it. Left out by a reply that names the place with `label` instead.
     */
    page: z.int().positive().nullable().optional(),
    /**
     * Human-readable Citation Label formatted by file type (#87), for example
     * "page 3", "section 3.2 Budget", or "sheet Events, rows 4 to 9".
     */
    label: z.string().min(1).optional(),
    /** DOCX section heading path (#87). */
    section: z.string().min(1).nullable().optional(),
    /** XLSX sheet name (#87). */
    sheet: z.string().min(1).nullable().optional(),
    /** First data row (from 1) of an XLSX or CSV chunk (#87). */
    row: z.int().positive().nullable().optional(),
  })
  // It says where it points: a page (null for a file without pages) or a label.
  .refine((citation) => citation.page !== undefined || citation.label !== undefined, {
    message: "a citation needs a page, even null, or a label",
    path: ["page"],
  });

export const chatAnswerDtoSchema = z
  .object({
    text: z.string(),
    citations: z.array(chatCitationDtoSchema),
    /** "not_available": nothing relevant was found, `text` is the fallback reply. */
    outcome: z.enum(["answered", "not_available"]),
    /** The same id as the x-request-id header, so a member can quote it when reporting a problem. */
    requestId: z.string().min(1),
    /**
     * The conversation the question and answer were saved in (#400); send it with the next
     * question to continue. The real route always sets it; the local chat mock leaves it out.
     */
    conversationId: z.uuid().optional(),
  })
  // A fallback reply never cites anything: a citation there would point at a source that was
  // judged not relevant.
  .refine((answer) => answer.outcome === "answered" || answer.citations.length === 0, {
    message: "a not_available answer has no citations",
    path: ["citations"],
  });

export type ChatCitationDto = z.infer<typeof chatCitationDtoSchema>;
export type ChatAnswerDto = z.infer<typeof chatAnswerDtoSchema>;

// Streaming ------------------------------------------------------------------

/**
 * PROPOSED for PBI-028, not agreed: with Content-Type application/x-ndjson, one event per line.
 * "delta" adds text; "done" carries the final, checked answer. A stream that ends without "done"
 * is broken. Only the local mock sends it today; the real route answers with one JSON object.
 */
export const chatStreamEventDtoSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("delta"), text: z.string() }),
  z.object({ type: z.literal("done"), answer: chatAnswerDtoSchema }),
]);

export type ChatStreamEventDto = z.infer<typeof chatStreamEventDtoSchema>;
