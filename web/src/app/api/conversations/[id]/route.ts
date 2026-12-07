import { withErrorHandler } from "@/server/middlewares/withErrorHandler";
import {
  mockDeleteConversation,
  mockGetConversation,
  mockRenameConversation,
} from "@/server/mock/chatHandlers";

// TEMPORARY MOCK (server/mock). 404 unless MOCK_AUTH_ENABLED=true outside production. The real
// route replaces this file (PBI-029).
export const GET = withErrorHandler(mockGetConversation);
export const DELETE = withErrorHandler(mockDeleteConversation);
// PROPOSED (docs/ENDPOINTS.md): rename, for the history list.
export const PATCH = withErrorHandler(mockRenameConversation);
