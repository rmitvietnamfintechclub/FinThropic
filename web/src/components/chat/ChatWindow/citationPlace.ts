import type { ChatCitationDto } from "@/contracts/chat.dto";

/** Where a citation points: its label ("section 4 Budget"), else "page N", else an empty string. */
export const citationPlace = (citation: ChatCitationDto) =>
  citation.label ?? (citation.page ? `page ${citation.page}` : "");
