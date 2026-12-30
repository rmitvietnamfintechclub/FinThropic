import "server-only";
// The only door into the chat module. Other modules and routes import from here, never from inner folders.
import { after } from "next/server";
import { getEnv } from "@/server/config/env";
import type { Handler } from "@/server/middlewares/withErrorHandler";
import { createChatController, withChatEnabled } from "./controllers/chat.controller";
import { createConversationController } from "./controllers/conversation.controller";
import { bilingualSteps, defaultSteps, runPipeline } from "./rag/pipeline";
import { PROMPT_VERSION } from "./rag/prompt";
import { SupabaseConversationRepository } from "./repositories/conversation.repository";
import { SupabaseTelemetryRepository } from "./repositories/telemetry.repository";
import { DefaultChatService } from "./services/chat.service";
import { DefaultConversationService } from "./services/conversation.service";
import { ObservedChatService } from "./services/observedChat.service";
import { observeSteps } from "./telemetry/trace";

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
  REWRITE_HISTORY_TURNS,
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
export {
  createBilingualSteps,
  createRagSteps,
  runPipeline,
  type RagPipelineDeps,
} from "./rag/pipeline";
export { PROMPT_VERSION } from "./rag/prompt";
export type { KeywordMatch, RagChunk, RagCitation, RagContext, RagStep } from "./rag/types";

const conversations = new SupabaseConversationRepository();

const observedBilingualSteps = observeSteps(bilingualSteps);
const observedDefaultSteps = observeSteps(defaultSteps);

/** For example "bilingual@a172fba": the search in use and the deployed commit. */
function pipelineVersion(): string {
  const { CHAT_BILINGUAL_SEARCH, VERCEL_GIT_COMMIT_SHA } = getEnv();
  return `${CHAT_BILINGUAL_SEARCH ? "bilingual" : "standard"}@${VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || "local"}`;
}

export const chatController = createChatController(
  new ObservedChatService(
    new DefaultChatService(
      (input) =>
        runPipeline(
          input,
          getEnv().CHAT_BILINGUAL_SEARCH ? observedBilingualSteps : observedDefaultSteps,
        ),
      conversations,
    ),
    {
      isEnabled: () => getEnv().CHAT_TELEMETRY_ENABLED,
      repository: new SupabaseTelemetryRepository(),
      afterReply: after,
      pipelineVersion,
      promptVersion: PROMPT_VERSION,
    },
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
