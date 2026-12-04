"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "@/common/ui/toast/toastStore";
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

/** How long the button shows a tick after a copy. */
const COPIED_MS = 2000;

export function useCopyAnswer(answer: ChatAnswerDto) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    try {
      if (!navigator.clipboard) throw new Error("No clipboard");
      await navigator.clipboard.writeText(answerAsText(answer));
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), COPIED_MS);
      toast.show({ id: "chat-copy", tone: "success", title: "Answer copied.", duration: 3000 });
    } catch {
      toast.show({
        id: "chat-copy",
        tone: "error",
        title: "We could not copy the answer. Select the text and copy it instead.",
        duration: 6000,
      });
    }
  }

  return { copied, copy };
}
