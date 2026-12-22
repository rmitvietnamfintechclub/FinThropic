import "server-only";

/**
 * The conversation, or the answer to rate, does not exist or is not the caller's (#400). The
 * controller answers 404 not_found for both, so an id never tells whether someone else's conversation exists.
 */
export class ConversationNotFoundError extends Error {
  constructor() {
    super("conversation not found");
    this.name = "ConversationNotFoundError";
  }
}
