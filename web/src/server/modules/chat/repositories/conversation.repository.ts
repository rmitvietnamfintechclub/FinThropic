import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/server/config/database.types";
import { createAdminClient, createUserClient } from "@/server/config/supabase";
import { REWRITE_HISTORY_TURNS } from "../constants/chat.constants";
import { ConversationNotFoundError } from "../errors";
import type {
  ChatTurn,
  Citation,
  ConversationHistoryRepository,
  ConversationRepository,
  HistoryTurn,
  StoredConversation,
  StoredMessage,
} from "../interfaces/chat.interface";

/** Postgres no_data_found: save_chat_turn found no such conversation for this user. */
const NO_DATA_FOUND = "P0002";

/** PostgREST's answer to a page after the last one ("Requested range not satisfiable"). */
const PAGE_PAST_THE_END = "PGRST103";

const CONVERSATION_COLUMNS = "id, title, updated_at";

/**
 * Only the columns a member's token may read: naming a monitoring column, or *, is refused (42501).
 */
const MESSAGE_COLUMNS = "id, role, content, citations, rating, outcome, request_id";

const toStoredConversation = (row: {
  id: string;
  title: string | null;
  updated_at: string;
}): StoredConversation => ({ id: row.id, title: row.title, updatedAt: row.updated_at });

// Repository: conversations and messages (#400, migration 20261214064445_conversation_policies.sql).
// - Reading uses the caller's token, so Row Level Security shows only their own conversations.
// - Listing, opening, renaming and deleting (#401) use the caller's token too. A conversation that
//   is someone else's is invisible to them, so it ends exactly like one that does not exist.
// - Saving uses the admin client: no member writes a message with their own token, so nobody can
//   forge an answer. save_chat_turn may be run with the secret key only, and it is given the user
//   id of the server-verified session, never one from the request (ADR 0036, like the audit log).
export class SupabaseConversationRepository
  implements ConversationRepository, ConversationHistoryRepository
{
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

  async recentHistory(
    conversationId: string,
    accessToken: string,
    maxTurns: number = REWRITE_HISTORY_TURNS,
  ): Promise<HistoryTurn[]> {
    if (!Number.isInteger(maxTurns) || maxTurns <= 0) return [];
    const { data, error } = await this.userClient(accessToken)
      .from("messages")
      .select("role, content")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(maxTurns * 2);
    if (error) throw new Error(`messages history read failed: ${error.message}`);

    const chronological = [...(data ?? [])].reverse();
    const turns: HistoryTurn[] = [];
    for (const row of chronological) {
      if ((row.role === "user" || row.role === "assistant") && row.content.trim() !== "") {
        turns.push({ role: row.role, text: row.content });
      }
    }
    return turns;
  }

  // Only the caller's own previous question (kept for backwards compatibility with callers).
  async previousQuestion(conversationId: string, accessToken: string): Promise<string | null> {
    const { data, error } = await this.userClient(accessToken)
      .from("messages")
      .select("content")
      .eq("conversation_id", conversationId)
      .eq("role", "user")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error("previous question read failed");
    return data?.content ?? null;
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

  async listOwn(
    accessToken: string,
    { page, pageSize }: { page: number; pageSize: number },
  ): Promise<{ items: StoredConversation[]; total: number }> {
    const client = this.userClient(accessToken);
    const first = (page - 1) * pageSize;
    const { data, error, count } = await client
      .from("conversations")
      .select(CONVERSATION_COLUMNS, { count: "exact" })
      // Newest first; the id breaks ties so a conversation never shows on two pages.
      .order("updated_at", { ascending: false })
      .order("id", { ascending: false })
      .range(first, first + pageSize - 1);
    if (error?.code === PAGE_PAST_THE_END) {
      // A page after the last one (the list shrank after a delete): an empty page with the real
      // total, so the screen can go back to the last page.
      const counted = await client
        .from("conversations")
        .select("id", { count: "exact", head: true });
      if (counted.error) throw new Error(`conversations count failed: ${counted.error.message}`);
      return { items: [], total: counted.count ?? 0 };
    }
    if (error) throw new Error(`conversations read failed: ${error.message}`);
    return { items: (data ?? []).map(toStoredConversation), total: count ?? 0 };
  }

  async findOwn(
    conversationId: string,
    accessToken: string,
  ): Promise<StoredConversation & { messages: StoredMessage[] }> {
    const client = this.userClient(accessToken);
    const { data: conversation, error } = await client
      .from("conversations")
      .select(CONVERSATION_COLUMNS)
      .eq("id", conversationId)
      .maybeSingle();
    if (error) throw new Error(`conversations read failed: ${error.message}`);
    if (!conversation) throw new ConversationNotFoundError();

    const { data: messages, error: messagesError } = await client
      .from("messages")
      .select(MESSAGE_COLUMNS)
      .eq("conversation_id", conversationId)
      // save_chat_turn gives the question the earlier time; the id only breaks an exact tie.
      .order("created_at", { ascending: true })
      .order("id", { ascending: true });
    if (messagesError) throw new Error(`messages read failed: ${messagesError.message}`);

    return {
      ...toStoredConversation(conversation),
      messages: (messages ?? []).map((row) => ({
        id: row.id,
        role: row.role,
        content: row.content,
        // save_chat_turn stores the citations the API returned, and the table only takes an array
        // (messages_citations_array_check).
        citations: row.citations as unknown as Citation[],
        rating: row.rating,
        outcome: row.outcome,
        requestId: row.request_id,
      })),
    };
  }

  async renameOwn(
    conversationId: string,
    title: string,
    accessToken: string,
  ): Promise<StoredConversation> {
    // Only the title changes: a member's token may update no other column, and no trigger moves
    // updated_at, so the conversation keeps its place in the list (agreed 07/12).
    const { data, error } = await this.userClient(accessToken)
      .from("conversations")
      .update({ title })
      .eq("id", conversationId)
      .select(CONVERSATION_COLUMNS)
      .maybeSingle();
    if (error) throw new Error(`conversations rename failed: ${error.message}`);
    if (!data) throw new ConversationNotFoundError();
    return toStoredConversation(data);
  }

  async deleteOwn(conversationId: string, accessToken: string): Promise<void> {
    // Its messages go with it (on delete cascade).
    const { data, error } = await this.userClient(accessToken)
      .from("conversations")
      .delete()
      .eq("id", conversationId)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(`conversations delete failed: ${error.message}`);
    if (!data) throw new ConversationNotFoundError();
  }
}
