"use client";

import { useEffect, useRef } from "react";
import PromptBar from "./sub-components/PromptBar";
import { CHAT_QUESTION_MAX_LENGTH } from "@/contracts/chat.dto";
import { useChatStore } from "@/stores/chat.store";
import { TurnView } from "./sub-components/TurnView";
import { useChatWindow } from "./hooks/useChatWindow.hook";

// Package entry: view only. Owner: Frontend 3. PBI-005, PBI-011, PBI-019, PBI-028, PBI-029.
// The conversation and the question box, with every state of wireframe screen 4 (#210).
export function ChatWindow() {
  const chat = useChatWindow();
  const citation = useChatStore((state) => state.citation);
  const openCitation = useChatStore((state) => state.openCitation);
  const scroller = useRef<HTMLDivElement>(null);
  const conversation = useRef<HTMLOListElement>(null);
  // Follow new text only while the reader is at the bottom.
  const follow = useRef(true);

  useEffect(() => {
    const element = scroller.current;
    if (element && follow.current) element.scrollTop = element.scrollHeight;
  }, [chat.turns]);

  // Typed-out text makes the conversation grow without the turns changing: keep following it.
  const hasTurns = chat.turns.length > 0;
  useEffect(() => {
    const list = conversation.current;
    const element = scroller.current;
    if (!list || !element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (follow.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [hasTurns]);

  const empty = chat.load === "ready" && chat.turns.length === 0;

  return (
    <section aria-label="Chat" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        ref={scroller}
        className="min-h-0 flex-1 overflow-y-auto px-4 sm:px-6"
        onScroll={(event) => {
          const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
          follow.current = scrollHeight - scrollTop - clientHeight < 80;
        }}
      >
        <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col py-6">
          <h1 className="sr-only">FinThropic chat</h1>
          {empty ? (
            <div className="m-auto flex flex-col items-center gap-3 text-center">
              <p className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
                Ask a question about your club documents.
              </p>
              <p className="text-ink-muted">
                Answers come only from the club&apos;s documents, with sources.
              </p>
              <p lang="vi" className="text-ink-muted">
                Bạn có thể hỏi bằng tiếng Việt hoặc tiếng Anh.
              </p>
            </div>
          ) : null}
          {chat.load === "loading" ? (
            <p role="status" className="m-auto text-sm text-ink-muted">
              Opening the conversation…
            </p>
          ) : null}
          {chat.load === "failed" ? (
            <div className="m-auto flex flex-col items-center gap-3 text-center">
              <p role="alert">We could not open this conversation.</p>
              <button
                type="button"
                onClick={chat.reload}
                className="min-h-11 cursor-pointer rounded-full border border-neutral-500 px-5 text-sm font-medium hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-ink"
              >
                Try again
              </button>
            </div>
          ) : null}
          {chat.turns.length > 0 ? (
            // Retry takes its button away, so the focus moves here rather than to the page. Not
            // the question box: on a phone that would open the keyboard over the answer. Mounted
            // afresh each time a conversation opens, so it fades in on every switch.
            <ol
              ref={conversation}
              aria-label="Conversation"
              tabIndex={-1}
              className="flex flex-col gap-8 outline-none duration-200 ease-out animate-in fade-in slide-in-from-bottom-1 motion-reduce:animate-none"
            >
              {chat.turns.map((turn) => (
                <TurnView
                  key={turn.key}
                  turn={turn}
                  busy={chat.busy}
                  openNumber={
                    turn.answer?.citations.find((item) => item.chunkId === citation?.chunkId)
                      ?.number
                  }
                  onRetry={() => {
                    conversation.current?.focus({ preventScroll: true });
                    chat.retry(turn.key);
                  }}
                  onCite={({ chunkId, number }) => openCitation({ chunkId, number })}
                  onRate={(rating) => void chat.rate(turn.key, rating)}
                />
              ))}
            </ol>
          ) : null}
        </div>
      </div>

      <p role="status" className="sr-only">
        {chat.announcement}
      </p>

      <div className="px-4 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-2">
          {chat.disabled ? (
            <p className="rounded-2xl bg-brand-gold px-4 py-2.5 text-sm text-on-gold">
              Chat is temporarily switched off. Please try again later.
            </p>
          ) : null}
          <PromptBar
            label="Your question"
            placeholder={
              chat.turns.length > 0 ? "Ask a follow-up question…" : "Ask in English or Vietnamese…"
            }
            busy={chat.busy}
            disabled={chat.disabled}
            sendBlocked={chat.load !== "ready"}
            maxLength={CHAT_QUESTION_MAX_LENGTH}
            onSend={(text) => {
              follow.current = true;
              chat.send(text);
            }}
            onStop={chat.stop}
          />
          <p className="text-center text-xs text-ink-muted">
            Check the sources before you rely on an answer.
          </p>
        </div>
      </div>
    </section>
  );
}
