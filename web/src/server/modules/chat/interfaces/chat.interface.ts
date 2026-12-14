import "server-only";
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

export interface ChatService {
  ask(input: {
    conversationId?: string;
    question: string;
    session: Session;
    /** The reply's request id, kept with the saved answer so a reopened one carries it too. */
    requestId: string;
  }): Promise<{
    text: string;
    citations: Citation[];
    outcome: "answered" | "not_available";
    /** The conversation the turn was saved in: the one asked with, or a new one. */
    conversationId: string;
  }>;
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

export interface ConversationRepository {
  /**
   * Throws ConversationNotFoundError unless the conversation exists and is the caller's. Reads with
   * the caller's token, so Row Level Security decides.
   */
  assertOwn(conversationId: string, accessToken: string): Promise<void>;
  /**
   * Saves the question and its answer in one transaction and returns the conversation id. Throws
   * ConversationNotFoundError when `conversationId` is gone or is not `userId`'s.
   */
  saveTurn(turn: ChatTurn): Promise<string>;
}
