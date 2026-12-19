import "server-only";
// The only door into the chat module. Other modules and routes import from here, never from inner folders.
import { getEnv } from "@/server/config/env";
import type { Handler } from "@/server/middlewares/withErrorHandler";
import { createChatController, withChatEnabled } from "./controllers/chat.controller";
import { createConversationController } from "./controllers/conversation.controller";
import { runPipeline, bilingualSteps } from "./rag/pipeline";
import { SupabaseConversationRepository } from "./repositories/conversation.repository";
import { DefaultChatService } from "./services/chat.service";
import { DefaultConversationService } from "./services/conversation.service";

export type * from "./interfaces/chat.interface";
export {
  CHAT_ALLOWED_ROLES,
  VECTOR_SEARCH_LIMIT,
  KEYWORD_SEARCH_LIMIT,
  FALLBACK_REPLIES,
  FALLBACK_REPLY,
  FALLBACK_REPLY_VI,
  MERGED_CONTEXT_LIMIT,
  RELEVANCE_THRESHOLD,
  RERANK_CANDIDATE_LIMIT,
  RERANK_TIMEOUT_MS,
} from "./constants/chat.constants";
export {
  detectAnswerLanguage,
  fallbackReplyFor,
  isFallbackReplyText,
  questionLanguage,
  type QuestionLanguage,
} from "./rag/language";
export {
  buildCitation,
  CITATION_MARKER_REGEX,
  extractCitationNumbers,
  formatCitationLabel,
  splitMarkdownCodeSegments,
  stripMarkdownCodeBlocks,
  type MarkdownCodeSegment,
} from "./rag/citations";
export { mergeRrf } from "./rag/steps/mergeRrf.step";
export { createRagSteps, runPipeline, type RagPipelineDeps } from "./rag/pipeline";
export { PROMPT_VERSION } from "./rag/prompt";
export type { KeywordMatch, RagChunk, RagCitation, RagContext, RagStep } from "./rag/types";

const conversations = new SupabaseConversationRepository();

export const chatController = createChatController(
  new DefaultChatService(
    (input) => runPipeline(input, getEnv().CHAT_BILINGUAL_SEARCH ? bilingualSteps : undefined),
    conversations,
    async (id, token) =>
      getEnv().CHAT_BILINGUAL_SEARCH ? conversations.previousQuestion(id, token) : null,
  ),
);

/** List, open, rename and delete the caller's own conversations (#401). */
export const conversationController = createConversationController(
  new DefaultConversationService(conversations),
);

// The flag is read on each request, not at import, so importing this module never needs the
// environment and a change of the flag takes effect on the next deploy without code changes.
export function withChatApiEnabled(handler: Handler): Handler {
  return withChatEnabled(() => getEnv().CHAT_API_ENABLED, handler);
}
