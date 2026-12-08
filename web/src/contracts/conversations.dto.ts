import { z } from "zod";
import { chatAnswerDtoSchema } from "./chat.dto";

// Chat history and ratings. NOT AGREED: the list and delete routes are planned in
// docs/ENDPOINTS.md (PBI-029); reading one conversation and rating are proposals made for the chat
// screen. Only the local mock serves them today.

export const conversationSummaryDtoSchema = z.object({
  id: z.uuid(),
  title: z.string().min(1),
  updatedAt: z.iso.datetime(),
});

/** GET /api/conversations: the caller's own, newest first, paged like every list. */
export const conversationListDtoSchema = z.object({
  items: z.array(conversationSummaryDtoSchema),
  page: z.int().positive(),
  pageSize: z.int().positive(),
  total: z.int().nonnegative(),
});

export const ratingDtoSchema = z.enum(["up", "down"]);

/** PROPOSED, GET /api/conversations/:id: what reopening a conversation needs. */
export const conversationDtoSchema = z.object({
  id: z.uuid(),
  title: z.string().min(1),
  turns: z.array(
    z.object({
      question: z.string().min(1),
      answer: chatAnswerDtoSchema,
      rating: ratingDtoSchema.nullable(),
    }),
  ),
});

export const CONVERSATION_TITLE_MAX_LENGTH = 100;

/** PROPOSED, PATCH /api/conversations/:id: a new title chosen by the owner. */
export const renameConversationRequestDtoSchema = z.object({
  title: z.string().trim().min(1).max(CONVERSATION_TITLE_MAX_LENGTH),
});

/** The renamed row, as the list shows it. Renaming does not move it in the list. */
export const renameConversationResponseDtoSchema = conversationSummaryDtoSchema;

/** DELETE /api/conversations/:id answers 204 with no body. */
export const deleteConversationResponseDtoSchema = z.null();

/** PROPOSED, POST /api/ratings. The answer is named by its request id. */
export const ratingRequestDtoSchema = z.object({
  requestId: z.string().min(1).max(64),
  rating: ratingDtoSchema,
});

/** 204 with no body. */
export const ratingResponseDtoSchema = z.null();

export type ConversationSummaryDto = z.infer<typeof conversationSummaryDtoSchema>;
export type ConversationListDto = z.infer<typeof conversationListDtoSchema>;
export type ConversationDto = z.infer<typeof conversationDtoSchema>;
export type RatingDto = z.infer<typeof ratingDtoSchema>;
export type RenameConversationRequestDto = z.infer<typeof renameConversationRequestDtoSchema>;
export type RatingRequestDto = z.infer<typeof ratingRequestDtoSchema>;
