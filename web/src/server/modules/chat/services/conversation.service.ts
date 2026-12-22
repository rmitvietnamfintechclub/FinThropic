import "server-only";
import type { RatingRequestDto } from "@/contracts/conversations.dto";
import type { Session } from "@/server/modules/auth";
import { UNTITLED_CONVERSATION } from "../constants/chat.constants";
import type {
  Conversation,
  ConversationHistoryRepository,
  ConversationPage,
  ConversationService,
  ConversationSummary,
  ConversationTurn,
  StoredConversation,
  StoredMessage,
} from "../interfaces/chat.interface";

const summaryOf = (stored: StoredConversation): ConversationSummary => ({
  id: stored.id,
  // save_chat_turn always titles a conversation, but the column allows null.
  title: stored.title || UNTITLED_CONVERSATION,
  updatedAt: stored.updatedAt,
});

const RATINGS = new Map<number, "up" | "down">([
  [1, "up"],
  [-1, "down"],
]);

/**
 * Pairs each question with the answer saved right after it. save_chat_turn writes the two in one
 * transaction, so every question has its answer; a message without its pair (a row written some
 * other way) is skipped rather than shown half.
 */
export function toTurns(messages: StoredMessage[]): ConversationTurn[] {
  const turns: ConversationTurn[] = [];
  for (let index = 0; index < messages.length; index += 1) {
    const question = messages[index];
    const answer = messages[index + 1];
    if (question.role !== "user" || answer?.role !== "assistant") continue;
    turns.push({
      question: question.content,
      answer: {
        text: answer.content,
        // A fallback reply never cites anything (the chat contract checks it), so an answer saved
        // without an outcome is read from its citations.
        citations: answer.citations,
        outcome:
          answer.outcome === "answered" || answer.outcome === "not_available"
            ? answer.outcome
            : answer.citations.length > 0
              ? "answered"
              : "not_available",
        // Saved with every answer since #401. The message id has the same shape, so an answer saved
        // without one still opens.
        requestId: answer.requestId ?? answer.id,
      },
      rating: answer.rating === null ? null : (RATINGS.get(answer.rating) ?? null),
    });
    index += 1;
  }
  return turns;
}

// Service: the caller's chat history (#401). It passes the caller's token to every read and write,
// so the database decides what is theirs, and shapes rows into what the history screen shows.
export class DefaultConversationService implements ConversationService {
  constructor(private readonly repository: ConversationHistoryRepository) {}

  async list(
    session: Session,
    page: { page: number; pageSize: number },
  ): Promise<ConversationPage> {
    const { items, total } = await this.repository.listOwn(session.accessToken, page);
    return { items: items.map(summaryOf), page: page.page, pageSize: page.pageSize, total };
  }

  async open(conversationId: string, session: Session): Promise<Conversation> {
    const { messages, ...stored } = await this.repository.findOwn(
      conversationId,
      session.accessToken,
    );
    const { id, title } = summaryOf(stored);
    return { id, title, turns: toTurns(messages) };
  }

  async rename(
    conversationId: string,
    title: string,
    session: Session,
  ): Promise<ConversationSummary> {
    return summaryOf(await this.repository.renameOwn(conversationId, title, session.accessToken));
  }

  rate({ requestId, rating }: RatingRequestDto, session: Session): Promise<void> {
    return this.repository.rateOwn(session.userId, requestId, rating === "up" ? 1 : -1);
  }

  remove(conversationId: string, session: Session): Promise<void> {
    return this.repository.deleteOwn(conversationId, session.accessToken);
  }
}
