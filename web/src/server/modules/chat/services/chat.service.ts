import "server-only";
import { CONVERSATION_TITLE_MAX_LENGTH } from "@/contracts/conversations.dto";
import type { Session } from "@/server/modules/auth";
import { REWRITE_HISTORY_TURNS } from "../constants/chat.constants";
import type { ChatService, ConversationRepository } from "../interfaces/chat.interface";
import type { RagContext } from "../rag/types";

/** Runs the answering pipeline. runPipeline in production, a fake in tests. */
export type PipelineRunner = (
  input: Pick<RagContext, "question" | "history" | "session" | "onDelta" | "signal">,
) => Promise<RagContext>;

/**
 * A new conversation's title: its first question, at most CONVERSATION_TITLE_MAX_LENGTH, the
 * rename limit. A character made of two UTF-16 units (an emoji) is never cut in half.
 */
export function conversationTitle(question: string): string {
  const cut = question.trim().slice(0, CONVERSATION_TITLE_MAX_LENGTH);
  return (/[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut).trimEnd();
}

// Service: business rules. Receives the pipeline runner and the conversations repository, so a test
// can pass fakes.
export class DefaultChatService implements ChatService {
  constructor(
    private readonly runPipeline: PipelineRunner,
    private readonly conversations: ConversationRepository,
  ) {}

  ask(input: { conversationId?: string; question: string; session: Session; requestId: string }) {
    return this.execute(input);
  }

  askStream(
    input: {
      conversationId?: string;
      question: string;
      session: Session;
      requestId: string;
    },
    callbacks: { onDelta: (text: string) => void; signal?: AbortSignal },
  ) {
    return this.execute(input, callbacks);
  }

  private async execute(
    {
      conversationId,
      question,
      session,
      requestId,
    }: {
      conversationId?: string;
      question: string;
      session: Session;
      requestId: string;
    },
    stream?: { onDelta: (text: string) => void; signal?: AbortSignal },
  ) {
    // Before the pipeline, so an id that is not the caller's costs no AI call.
    let history: RagContext["history"] = [];
    if (conversationId !== undefined) {
      await this.conversations.assertOwn(conversationId, session.accessToken);
      history =
        (await this.conversations.recentHistory?.(
          conversationId,
          session.accessToken,
          REWRITE_HISTORY_TURNS,
        )) ?? [];
    }

    // A provider failure or stream abort throws here, before anything is saved: a retry leaves no half turn.
    const ctx = await this.runPipeline({
      question,
      history,
      session,
      ...(stream ? { onDelta: stream.onDelta, signal: stream.signal } : {}),
    });

    // The pipeline always ends with an outcome and an answer: the threshold step gives the fallback
    // reply, the generate step gives an answer or the fallback. Anything else is a bug, not a reply.
    if (ctx.outcome === undefined || ctx.answer === undefined) {
      throw new Error("the answering pipeline ended without an answer");
    }

    const citations = ctx.outcome === "answered" ? ctx.citations : [];
    // The checked answer (never raw deltas) and the fallback reply are saved in one transaction.
    const savedId = await this.conversations.saveTurn({
      userId: session.userId,
      conversationId,
      title: conversationTitle(question),
      question,
      answer: ctx.answer,
      citations,
      outcome: ctx.outcome,
      requestId,
    });

    return { text: ctx.answer, citations, outcome: ctx.outcome, conversationId: savedId };
  }
}
