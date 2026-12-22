import "server-only";
import type { RatingRequestDto } from "@/contracts/conversations.dto";
import type { Session } from "@/server/modules/auth";

export interface Citation {
  /** The `[n]` marker in the answer text that this citation resolves. */
  number: number;
  chunkId: string;
  documentName: string;
  page: number | null;
  label?: string;
  section?: string | null;
  sheet?: string | null;
  row?: number | null;
}

export interface ChatAskInput {
  conversationId?: string;
  question: string;
  session: Session;
  /** The reply's request id, kept with the saved answer so a reopened one carries it too. */
  requestId: string;
}

export interface ChatAskResult {
  text: string;
  citations: Citation[];
  outcome: "answered" | "not_available";
  /** The conversation the turn was saved in: the one asked with, or a new one. */
  conversationId: string;
}

export interface ChatService {
  ask(input: ChatAskInput): Promise<ChatAskResult>;
  /**
   * Streaming variant (#405, PBI-028.1): invokes `onDelta` with safe, citation-checked text as
   * the model writes it, runs the full citation check, saves the checked turn, and returns the
   * final result. Never calls `onDelta` for a fallback reply and never saves if aborted or failed.
   */
  askStream?(
    input: ChatAskInput,
    callbacks: { onDelta: (text: string) => void; signal?: AbortSignal },
  ): Promise<ChatAskResult>;
}

/** One question and its answer, saved together (#400). */
export interface ChatTurn {
  /** From the server-verified session, never from the request. */
  userId: string;
  /** Left out to start a conversation. */
  conversationId?: string;
  /** A new conversation's title; not used when adding to one. */
  title: string;
  question: string;
  answer: string;
  citations: Citation[];
  /** Shown again when the conversation is reopened (#401). */
  outcome: "answered" | "not_available";
  /** The request id of the reply that carried the answer; a rating names the answer by it. */
  requestId: string;
}

/** One turn message loaded from `messages` for follow-up rewriting (#147). */
export interface HistoryTurn {
  role: "user" | "assistant";
  text: string;
}

export interface ConversationRepository {
  /**
   * Throws ConversationNotFoundError unless the conversation exists and is the caller's. Reads with
   * the caller's token, so Row Level Security decides.
   */
  assertOwn(conversationId: string, accessToken: string): Promise<void>;
  /**
   * Loads the last `maxTurns` question-and-answer turns from `messages` in chronological order
   * (oldest first) using the caller's token (#147).
   */
  recentHistory(
    conversationId: string,
    accessToken: string,
    maxTurns?: number,
  ): Promise<HistoryTurn[]>;
  /**
   * Saves the question and its answer in one transaction and returns the conversation id. Throws
   * ConversationNotFoundError when `conversationId` is gone or is not `userId`'s.
   */
  saveTurn(turn: ChatTurn): Promise<string>;
}

// Chat history (#401) -------------------------------------------------------------------------

/** One row of the history list. */
export interface ConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
}

/** A saved message, with only the columns a member's token may read (migration 20261214064445). */
export interface StoredMessage {
  id: string;
  role: string;
  content: string;
  citations: Citation[];
  /** -1 (down), 1 (up) or null. */
  rating: number | null;
  /** On answers only. */
  outcome: string | null;
  /** On answers only. */
  requestId: string | null;
}

export interface StoredConversation {
  id: string;
  /** Nullable in the table; save_chat_turn always sets one. */
  title: string | null;
  updatedAt: string;
}

/** One question and its answer, as reopening shows them. */
export interface ConversationTurn {
  question: string;
  answer: {
    text: string;
    citations: Citation[];
    outcome: "answered" | "not_available";
    requestId: string;
  };
  rating: "up" | "down" | null;
}

export interface Conversation {
  id: string;
  title: string;
  turns: ConversationTurn[];
}

export interface ConversationPage {
  items: ConversationSummary[];
  page: number;
  pageSize: number;
  total: number;
}

/**
 * Reads and changes the caller's own conversations. Every method runs with the caller's token, so
 * Row Level Security decides; one that is not theirs, or is gone, throws ConversationNotFoundError.
 */
export interface ConversationHistoryRepository {
  listOwn(
    accessToken: string,
    page: { page: number; pageSize: number },
  ): Promise<{ items: StoredConversation[]; total: number }>;
  /** The conversation and its messages, oldest first. */
  findOwn(
    conversationId: string,
    accessToken: string,
  ): Promise<StoredConversation & { messages: StoredMessage[] }>;
  renameOwn(
    conversationId: string,
    title: string,
    accessToken: string,
  ): Promise<StoredConversation>;
  deleteOwn(conversationId: string, accessToken: string): Promise<void>;
  /** Rates that person's own answer (-1 or 1). Throws ConversationNotFoundError when they have none. */
  rateOwn(userId: string, answerRequestId: string, rating: 1 | -1): Promise<void>;
}

export interface ConversationService {
  list(session: Session, page: { page: number; pageSize: number }): Promise<ConversationPage>;
  open(conversationId: string, session: Session): Promise<Conversation>;
  rename(conversationId: string, title: string, session: Session): Promise<ConversationSummary>;
  remove(conversationId: string, session: Session): Promise<void>;
  /** Saves a thumbs up or down on one of the caller's own answers (#495). */
  rate(rating: RatingRequestDto, session: Session): Promise<void>;
}
