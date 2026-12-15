import type {
  ConversationDto,
  ConversationListDto,
  ConversationSummaryDto,
} from "@/contracts/conversations.dto";
import type {
  Conversation,
  ConversationPage,
  ConversationSummary,
} from "../interfaces/chat.interface";
import { toChatAnswerDto } from "./chat.dto";

// DTO: what the history routes return (#401). The shapes are the shared contract, and fields are
// copied by name, so no other column can leak out.

export function toConversationSummaryDto(summary: ConversationSummary): ConversationSummaryDto {
  return { id: summary.id, title: summary.title, updatedAt: summary.updatedAt };
}

export function toConversationListDto(page: ConversationPage): ConversationListDto {
  return {
    items: page.items.map(toConversationSummaryDto),
    page: page.page,
    pageSize: page.pageSize,
    total: page.total,
  };
}

/** Each answer is the same object POST /api/chat returned for it, so the screen shows it the same way. */
export function toConversationDto(conversation: Conversation): ConversationDto {
  return {
    id: conversation.id,
    title: conversation.title,
    turns: conversation.turns.map((turn) => ({
      question: turn.question,
      answer: toChatAnswerDto(
        { ...turn.answer, conversationId: conversation.id },
        turn.answer.requestId,
      ),
      rating: turn.rating,
    })),
  };
}
