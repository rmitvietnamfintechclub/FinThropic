import { z } from "zod";
import {
  type ConversationQueryDto,
  conversationQueryDtoSchema,
  type RatingRequestDto,
  ratingRequestDtoSchema,
  type RenameConversationRequestDto,
  renameConversationRequestDtoSchema,
} from "@/contracts/conversations.dto";

// Validator: every input of the history routes (#401) is checked here before a service sees it. A bad
// value is a ZodError, which withErrorHandler turns into 400 invalid_request.

const conversationIdSchema = z.uuid();

/** Reads and checks page and pageSize of GET /api/conversations. Unknown parameters are dropped. */
export function readConversationQuery(request: Request): ConversationQueryDto {
  return conversationQueryDtoSchema.parse(Object.fromEntries(new URL(request.url).searchParams));
}

/**
 * Reads and checks the `:id` of /api/conversations/:id. Malformed percent-encoding or an id that is
 * not a uuid is a 400, never a database error.
 */
export function readConversationId(request: Request): string {
  const raw = new URL(request.url).pathname.split("/").pop() ?? "";
  let decoded: unknown;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = undefined;
  }
  return conversationIdSchema.parse(decoded);
}

/**
 * Reads and checks the body of PATCH /api/conversations/:id: a title, trimmed, 1 to 100 characters.
 * A body that is not JSON is treated like an empty one, so both end as 400.
 */
export async function readRenameRequest(request: Request): Promise<RenameConversationRequestDto> {
  const body: unknown = await request.json().catch(() => undefined);
  return renameConversationRequestDtoSchema.parse(body);
}

/** Reads and checks the body of POST /api/ratings: the answer's request id, and "up" or "down". */
export async function readRatingRequest(request: Request): Promise<RatingRequestDto> {
  const body: unknown = await request.json().catch(() => undefined);
  return ratingRequestDtoSchema.parse(body);
}
