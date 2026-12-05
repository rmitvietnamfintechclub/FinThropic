"use client";

import { useCopyText } from "@/common/hooks/useCopyText.hook";
import type { ChatAnswerDto, ChatCitationDto } from "@/contracts/chat.dto";

// Copying one answer to the clipboard. No JSX.

const placeOf = (citation: ChatCitationDto) =>
  citation.label ?? (citation.page ? `page ${citation.page}` : "");

/**
 * The answer as it was written (Markdown), with its sources listed under it, so the [n] markers
 * still mean something once pasted somewhere else.
 */
export function answerAsText(answer: ChatAnswerDto): string {
  if (answer.citations.length === 0) return answer.text;
  const sources = answer.citations.map((citation) => {
    const place = placeOf(citation);
    return `[${citation.number}] ${citation.documentName}${place ? `, ${place}` : ""}`;
  });
  return `${answer.text}\n\nSources:\n${sources.join("\n")}`;
}

export function useCopyAnswer(answer: ChatAnswerDto) {
  const { copied, copy } = useCopyText({
    id: "chat-copy",
    done: "Answer copied.",
    failed: "We could not copy the answer. Select the text and copy it instead.",
  });
  return { copied, copy: () => copy(answerAsText(answer)) };
}
