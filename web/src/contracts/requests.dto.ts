import { z } from "zod";
import { pageOf, pageQueryShape } from "./paging";

// Requests for a missing document (PBI-050, #389; API #391). When the chatbot has no answer, a member
// asks the Admins for the document; one Admin takes the request and closes it with a document and a
// reason, or rejects it with a reason. docs/ENDPOINTS.md has the routes.

export const REQUEST_STATUSES = ["open", "taken", "done", "rejected"] as const;
export const requestStatusDtoSchema = z.enum(REQUEST_STATUSES);

/** 500 is the database limit on a note and a reason (20261228105934_document_requests.sql). */
export const REQUEST_TEXT_MAX_LENGTH = 500;
const text = z.string().trim().min(1).max(REQUEST_TEXT_MAX_LENGTH);

const person = z.object({ id: z.uuid(), name: z.string() });

export const documentRequestDtoSchema = z.object({
  id: z.uuid(),
  /** A copy of the question asked in the chat, taken by the server, never sent by the browser. */
  question: z.string().min(1),
  note: z.string().nullable(),
  /** When the question was asked in the chat. */
  askedAt: z.iso.datetime({ offset: true }),
  /** When the request was sent. */
  createdAt: z.iso.datetime({ offset: true }),
  status: requestStatusDtoSchema,
  requester: person,
  /** The Admin who took it; null while it is open. */
  handler: person.nullable(),
  takenAt: z.iso.datetime({ offset: true }).nullable(),
  /**
   * The document that answers it. Null when there is none, when it was deleted later, and when the
   * reader may not read it (an EBMB document for a member): Row Level Security decides.
   */
  document: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  /** Why it answers the question, or why it was rejected. */
  reason: z.string().nullable(),
  closedAt: z.iso.datetime({ offset: true }).nullable(),
});

/** GET /api/requests: an Admin gets every request, anyone else only their own. Newest first. */
export const documentRequestQueryDtoSchema = z.object({
  ...pageQueryShape,
  status: requestStatusDtoSchema.optional(),
});
export const documentRequestListDtoSchema = pageOf(documentRequestDtoSchema);

/**
 * POST /api/requests. `requestId` is the `requestId` of the chat answer that had no information
 * (`chatAnswerDtoSchema`); the server finds that answer among the caller's own and copies its
 * question and time.
 */
export const createDocumentRequestDtoSchema = z.object({
  requestId: z.string().min(1).max(200),
  note: text.optional(),
});

/** 201 when this call created the request; 200 with `isNew: false` when it was sent before. */
export const createdDocumentRequestDtoSchema = z.object({
  request: documentRequestDtoSchema,
  isNew: z.boolean(),
});

/** POST /api/requests/:id/close, by the Admin who took it. */
export const closeDocumentRequestDtoSchema = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("done"), documentId: z.uuid(), reason: text }),
  z.object({ outcome: z.literal("rejected"), reason: text }),
]);

/** 409 from POST /api/requests/:id/take when another Admin took it first (AC3). */
export const alreadyTakenDtoSchema = z.object({
  error: z.literal("already_taken"),
  handler: z.object({ name: z.string() }),
  requestId: z.string(),
});

export type RequestStatusDto = z.infer<typeof requestStatusDtoSchema>;
export type DocumentRequestDto = z.infer<typeof documentRequestDtoSchema>;
export type DocumentRequestQueryDto = z.infer<typeof documentRequestQueryDtoSchema>;
export type DocumentRequestListDto = z.infer<typeof documentRequestListDtoSchema>;
export type CreateDocumentRequestDto = z.infer<typeof createDocumentRequestDtoSchema>;
export type CreatedDocumentRequestDto = z.infer<typeof createdDocumentRequestDtoSchema>;
export type CloseDocumentRequestDto = z.infer<typeof closeDocumentRequestDtoSchema>;
