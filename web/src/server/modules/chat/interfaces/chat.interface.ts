import "server-only";
import type { Session } from "@/server/modules/auth";

export interface Citation {
  /** The `[n]` marker in the answer text that this citation resolves. */
  number: number;
  chunkId: string;
  documentName: string;
  page: number | null;
  label?: string;
  section?: string | null;
  sheet?: string | null;
  row?: number | null;
}

export interface ChatService {
  ask(input: {
    conversationId?: string;
    question: string;
    session: Session;
  }): Promise<{ text: string; citations: Citation[]; outcome: "answered" | "not_available" }>;
}
