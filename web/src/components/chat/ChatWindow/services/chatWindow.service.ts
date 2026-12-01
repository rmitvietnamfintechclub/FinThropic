import { API_ROUTES } from "@/config/api-routes";
import {
  chatAnswerDtoSchema,
  chatStreamEventDtoSchema,
  type ChatAnswerDto,
  type ChatRequestDto,
} from "@/contracts/chat.dto";
import {
  conversationDtoSchema,
  ratingResponseDtoSchema,
  type ConversationDto,
  type RatingRequestDto,
} from "@/contracts/conversations.dto";
import { ContractError, fetchOk, getJson, readLines } from "@/utils/http";

// Service: knows which routes to call and parses what comes back with the shared contracts.

/** The stream ended, or failed, before the final answer. */
export class BrokenStreamError extends Error {}

const STREAM_TYPE = "application/x-ndjson";

/** Asks a question. A streamed reply reports each part to `onText` as it arrives. */
export async function askQuestion(
  request: ChatRequestDto,
  { signal, onText }: { signal: AbortSignal; onText: (soFar: string) => void },
): Promise<ChatAnswerDto> {
  const response = await fetchOk(API_ROUTES.chat, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
    signal,
  });

  if (!response.headers.get("content-type")?.startsWith(STREAM_TYPE)) {
    const parsed = chatAnswerDtoSchema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new ContractError(API_ROUTES.chat);
    return parsed.data;
  }

  let text = "";
  try {
    for await (const line of readLines(response)) {
      const event = chatStreamEventDtoSchema.parse(JSON.parse(line));
      if (event.type === "done") return event.answer;
      text += event.text;
      onText(text);
    }
  } catch {
    throw new BrokenStreamError();
  }
  throw new BrokenStreamError();
}

export function getConversation(id: string): Promise<ConversationDto> {
  return getJson(`${API_ROUTES.conversations}/${encodeURIComponent(id)}`, conversationDtoSchema);
}

export function sendRating(rating: RatingRequestDto): Promise<null> {
  return getJson(API_ROUTES.ratings, ratingResponseDtoSchema, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(rating),
  });
}
