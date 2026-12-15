import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createAdminClient, createUserClient } from "@/server/config/supabase";
import { ConversationNotFoundError } from "../errors";
import type { ChatTurn, ConversationRepository } from "../interfaces/chat.interface";

/** Postgres no_data_found: save_chat_turn found no such conversation for this user. */
const NO_DATA_FOUND = "P0002";

// Repository: conversations and messages (#400, migration 20261214064445_conversation_policies.sql).
// - Reading uses the caller's token, so Row Level Security shows only their own conversations.
// - Saving uses the admin client: no member writes a message with their own token, so nobody can
//   forge an answer. save_chat_turn may be run with the secret key only, and it is given the user
//   id of the server-verified session, never one from the request (ADR 0036, like the audit log).
export class SupabaseConversationRepository implements ConversationRepository {
  constructor(
    private readonly userClient: (
      accessToken: string,
    ) => SupabaseClient<Database> = createUserClient,
    private readonly adminClient: () => SupabaseClient<Database> = createAdminClient,
  ) {}

  async assertOwn(conversationId: string, accessToken: string): Promise<void> {
    const { data, error } = await this.userClient(accessToken)
      .from("conversations")
      .select("id")
      .eq("id", conversationId)
      .maybeSingle();
    if (error) throw new Error(`conversations read failed: ${error.message}`);
    if (!data) throw new ConversationNotFoundError();
  }

  async saveTurn(turn: ChatTurn): Promise<string> {
    const { data, error } = await this.adminClient().rpc("save_chat_turn", {
      p_user_id: turn.userId,
      p_question: turn.question,
      p_answer: turn.answer,
      // Kept as the API returns them, so reopening a conversation (#401) shows the same sources.
      p_citations: turn.citations.map((citation) => ({ ...citation })),
      p_outcome: turn.outcome,
      p_request_id: turn.requestId,
      ...(turn.conversationId === undefined
        ? { p_title: turn.title }
        : { p_conversation_id: turn.conversationId }),
    });
    if (error) {
      // The conversation was deleted while the answer was being written, or is not this user's.
      if (error.code === NO_DATA_FOUND) throw new ConversationNotFoundError();
      throw new Error(`save_chat_turn failed: ${error.message}`);
    }
    return data;
  }
}
