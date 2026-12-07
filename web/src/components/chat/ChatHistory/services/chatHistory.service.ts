import { API_ROUTES } from "@/config/api-routes";
import {
  conversationListDtoSchema,
  deleteConversationResponseDtoSchema,
  renameConversationRequestDtoSchema,
  renameConversationResponseDtoSchema,
  type ConversationListDto,
  type ConversationSummaryDto,
} from "@/contracts/conversations.dto";
import { getJson } from "@/utils/http";

// Service: knows which routes to call and parses what comes back with the shared contracts.

/** The newest 100 conversations of the signed-in person. */
export function listConversations(): Promise<ConversationListDto> {
  return getJson(`${API_ROUTES.conversations}?page=1&pageSize=100`, conversationListDtoSchema);
}

/** PROPOSED route: gives a conversation a new title and answers with the renamed row. */
export async function renameConversation(
  id: string,
  title: string,
): Promise<ConversationSummaryDto> {
  return getJson(
    `${API_ROUTES.conversations}/${encodeURIComponent(id)}`,
    renameConversationResponseDtoSchema,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(renameConversationRequestDtoSchema.parse({ title })),
    },
  );
}

export function deleteConversation(id: string): Promise<null> {
  return getJson(
    `${API_ROUTES.conversations}/${encodeURIComponent(id)}`,
    deleteConversationResponseDtoSchema,
    { method: "DELETE" },
  );
}
