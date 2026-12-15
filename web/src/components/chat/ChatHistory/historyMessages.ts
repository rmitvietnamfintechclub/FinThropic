import { HttpError } from "@/utils/http";

// The words of a failed rename or delete. The server sends a status and a code, not a sentence
// (docs/ENDPOINTS.md), so the screen chooses the words from the status.

export interface Problem {
  title: string;
  /** Extra line for the toast, such as the request id to quote when reporting it. */
  lines?: string[];
  /** The conversation is gone on the server, so the list must be loaded again. */
  gone: boolean;
}

export function problemWith(action: "rename" | "delete", error: unknown): Problem {
  const status = error instanceof HttpError ? error.status : undefined;
  const requestId = error instanceof HttpError ? error.requestId : undefined;
  const lines = requestId ? [`Request id: ${requestId}`] : undefined;
  if (status === 404) {
    return { title: "This conversation no longer exists.", gone: true };
  }
  if (status === 429) {
    return { title: "Too many requests. Wait a moment, then try again.", lines, gone: false };
  }
  if (status === 400 && action === "rename") {
    return { title: "That title is not valid. Use 1 to 100 characters.", lines, gone: false };
  }
  return {
    title: `We could not ${action} the conversation. Try again.`,
    lines,
    gone: false,
  };
}
