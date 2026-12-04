import "server-only";
import type { ConversationDto } from "@/contracts/conversations.dto";
import { renderSamples } from "./chatData";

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

/** Saved some minutes apart, newest first, so the list keeps the order of the samples. */
function sampleHistory(): MockConversation[] {
  const now = Date.now();
  return renderSamples().map(({ question, content }, index) => ({
    id: crypto.randomUUID(),
    title: question,
    updatedAt: new Date(now - (index + 1) * 37 * 60_000).toISOString(),
    turns: [{ question, answer: { ...content, requestId: `sample-${index + 1}` }, rating: null }],
  }));
}

/** One person's conversations. A new person starts with one made-up one per kind of answer. */
export function conversationsOf(email: string): MockConversation[] {
  const all = state().conversations;
  let own = all.get(email);
  if (!own) {
    own = sampleHistory();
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
