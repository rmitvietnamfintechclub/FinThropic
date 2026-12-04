import "server-only";
import type { ConversationDto } from "@/contracts/conversations.dto";
import { citedAnswer, tableAnswer } from "./chatData";

// TEMPORARY MOCK STORAGE, in memory: it empties when the dev server restarts or at
// /api/mock/reset. Kept on globalThis because each route may be bundled on its own.

export type MockConversation = ConversationDto & { updatedAt: string };

interface MockChatState {
  conversations: Map<string, MockConversation[]>;
  /** Questions whose stream has broken once, so that Retry then succeeds. */
  broken: Set<string>;
}

const holder = globalThis as typeof globalThis & { mockChatState?: MockChatState };

function state(): MockChatState {
  holder.mockChatState ??= { conversations: new Map(), broken: new Set() };
  return holder.mockChatState;
}

export const resetMockChat = () => {
  holder.mockChatState = undefined;
};

function sample(
  n: number,
  daysAgo: number,
  question: string,
  content: ReturnType<typeof citedAnswer>,
): MockConversation {
  return {
    id: crypto.randomUUID(),
    title: question,
    updatedAt: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
    turns: [{ question, answer: { ...content, requestId: `sample-${n}` }, rating: null }],
  };
}

/** One person's conversations. A new person starts with three made-up ones. */
export function conversationsOf(email: string): MockConversation[] {
  const all = state().conversations;
  let own = all.get(email);
  if (!own) {
    own = [
      sample(1, 0, "What does the technology team do?", citedAnswer(false)),
      sample(2, 1, "Ban công nghệ làm gì?", citedAnswer(true)),
      sample(3, 6, "Show the event budget as a table", tableAnswer(false)),
    ];
    all.set(email, own);
  }
  return own;
}

export function removeConversation(email: string, id: string): boolean {
  const own = conversationsOf(email);
  const index = own.findIndex((conversation) => conversation.id === id);
  if (index < 0) return false;
  own.splice(index, 1);
  return true;
}

/** The renamed conversation, or null when the person has none with that id. */
export function renameConversation(
  email: string,
  id: string,
  title: string,
): MockConversation | null {
  const found = conversationsOf(email).find((conversation) => conversation.id === id);
  if (!found) return null;
  found.title = title;
  return found;
}

/** True the first time it is asked about a question, false after that. */
export function breaksNow(key: string): boolean {
  const { broken } = state();
  if (broken.has(key)) {
    broken.delete(key);
    return false;
  }
  broken.add(key);
  return true;
}
