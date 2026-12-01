import { API_ROUTES } from "@/config/api-routes";
import {
  conversationListDtoSchema,
  deleteConversationResponseDtoSchema,
  type ConversationListDto,
} from "@/contracts/conversations.dto";
import { getJson } from "@/utils/http";

// Service: knows which routes to call and parses what comes back with the shared contracts.

/** The newest 100 conversations of the signed-in person. */
export function listConversations(): Promise<ConversationListDto> {
  return getJson(`${API_ROUTES.conversations}?page=1&pageSize=100`, conversationListDtoSchema);
}

export function deleteConversation(id: string): Promise<null> {
  return getJson(
    `${API_ROUTES.conversations}/${encodeURIComponent(id)}`,
    deleteConversationResponseDtoSchema,
    { method: "DELETE" },
  );
}
