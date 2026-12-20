"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "@/common/ui/toast/toastStore";
import type { ChatAnswerDto } from "@/contracts/chat.dto";
import type { RatingDto } from "@/contracts/conversations.dto";
import { useChatStore } from "@/stores/chat.store";
import { HttpError } from "@/utils/http";
import { leaveIfSignedOut } from "@/utils/leaveIfSignedOut";
import { loadPage } from "@/utils/loadPage";
import {
  BrokenStreamError,
  askQuestion,
  getConversation,
  sendRating,
} from "../services/chatWindow.service";

// State and event handlers of the chat. No JSX.

export interface TurnError {
  kind: "unavailable" | "limit" | "unexpected";
  requestId?: string;
  retryAfterSeconds?: number;
}

export interface Turn {
  key: string;
  question: string;
  status: "waiting" | "streaming" | "done" | "error" | "broken" | "stopped" | "disabled";
  /** The text received so far from a stream. */
  partial: string;
  startedAt: number;
  /** How long the answer took. Unknown for a reopened conversation. */
  seconds?: number;
  answer?: ChatAnswerDto;
  error?: TurnError;
  rating: RatingDto | null;
  ratingPending: boolean;
}

/** "gone": the server no longer has the conversation (deleted elsewhere). */
type Load = "ready" | "loading" | "failed" | "gone";

const isBusy = (turn: Turn) => turn.status === "waiting" || turn.status === "streaming";

function describe(error: unknown): TurnError {
  if (!(error instanceof HttpError)) return { kind: "unexpected" };
  const { requestId, retryAfterSeconds } = error;
  if (error.status === 503) return { kind: "unavailable", requestId };
  if (error.status === 429) return { kind: "limit", requestId, retryAfterSeconds };
  return { kind: "unexpected", requestId };
}

/** Leaves the chat when the server says this person may not use it now. True when it did. */
function leftChat(error: unknown): boolean {
  if (leaveIfSignedOut(error)) return true;
  if (error instanceof HttpError && error.status === 403) {
    loadPage("/consent");
    return true;
  }
  return false;
}

export function useChatWindow() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [load, setLoad] = useState<Load>("ready");
  const [disabled, setDisabled] = useState(false);
  /** Read out politely when an answer arrives or fails. */
  const [announcement, setAnnouncement] = useState("");
  const conversationId = useRef<string | undefined>(undefined);
  const controller = useRef<AbortController | null>(null);
  /** Goes up when another conversation is shown, so late replies are ignored. */
  const generation = useRef(0);
  const sending = useRef(false);
  const counter = useRef(0);

  const patch = (key: string, change: Partial<Turn>) =>
    setTurns((all) => all.map((turn) => (turn.key === key ? { ...turn, ...change } : turn)));

  function cancel() {
    controller.current?.abort();
    controller.current = null;
    sending.current = false;
  }

  async function run(key: string, question: string) {
    sending.current = true;
    const abort = new AbortController();
    controller.current = abort;
    const mine = generation.current;
    const startedAt = Date.now();
    const current = () => mine === generation.current && !abort.signal.aborted;
    let received = "";
    setAnnouncement("");
    patch(key, { status: "waiting", partial: "", startedAt, error: undefined, answer: undefined });

    try {
      const answer = await askQuestion(
        { question, conversationId: conversationId.current },
        {
          signal: abort.signal,
          onText: (text) => {
            received = text;
            if (current()) patch(key, { status: "streaming", partial: text });
          },
        },
      );
      if (!current()) return;
      patch(key, { status: "done", answer, seconds: (Date.now() - startedAt) / 1000 });
      setAnnouncement(`FinThropic answered: ${answer.text}`);
      if (answer.conversationId) {
        conversationId.current = answer.conversationId;
        useChatStore.getState().setActive(answer.conversationId);
        useChatStore.getState().refreshHistory();
      }
    } catch (error) {
      if (!current() || leftChat(error)) return;
      if (error instanceof BrokenStreamError) {
        patch(key, { status: "broken", partial: received });
        setAnnouncement("The connection was interrupted. This answer is incomplete.");
      } else if (error instanceof HttpError && error.status === 404) {
        // The route answers 404 while chat is switched off.
        setDisabled(true);
        patch(key, { status: "disabled" });
        setAnnouncement("Chat is switched off.");
      } else {
        patch(key, { status: "error", error: describe(error) });
        setAnnouncement("Your question was not answered.");
      }
    } finally {
      if (controller.current === abort) {
        controller.current = null;
        sending.current = false;
      }
    }
  }

  /** An empty question sends nothing (#70, TC2). */
  function send(text: string) {
    const question = text.trim();
    // Only into an open conversation. While one is opening, or after it failed to open, a later
    // load would replace the messages and this question would disappear.
    if (!question || sending.current || disabled || load !== "ready") return;
    const key = `turn-${++counter.current}`;
    setTurns((all) => [
      ...all,
      {
        key,
        question,
        status: "waiting",
        partial: "",
        startedAt: Date.now(),
        rating: null,
        ratingPending: false,
      },
    ]);
    void run(key, question);
  }

  function retry(key: string) {
    const turn = turns.find((candidate) => candidate.key === key);
    if (turn && !sending.current && !disabled) void run(key, turn.question);
  }

  function stop() {
    cancel();
    setTurns((all) =>
      all.map((turn) => (isBusy(turn) ? { ...turn, status: "stopped" as const } : turn)),
    );
  }

  async function rate(key: string, rating: RatingDto) {
    const turn = turns.find((candidate) => candidate.key === key);
    if (!turn?.answer || turn.rating || turn.ratingPending) return;
    patch(key, { ratingPending: true });
    try {
      await sendRating({ requestId: turn.answer.requestId, rating });
      patch(key, { rating, ratingPending: false });
    } catch (error) {
      patch(key, { ratingPending: false });
      if (leftChat(error)) return;
      toast.show({
        id: "chat-rating",
        tone: "error",
        title:
          error instanceof HttpError && error.status === 501
            ? "Feedback isn't available yet."
            : "We could not save your feedback. Try again.",
        duration: 6000,
      });
    }
  }

  async function open(id: string | null) {
    cancel();
    const mine = ++generation.current;
    conversationId.current = id ?? undefined;
    setTurns([]);
    setAnnouncement("");
    if (!id) {
      setLoad("ready");
      return;
    }
    setLoad("loading");
    try {
      const conversation = await getConversation(id);
      if (mine !== generation.current) return;
      setTurns(
        conversation.turns.map((saved) => ({
          key: `turn-${++counter.current}`,
          question: saved.question,
          status: "done" as const,
          partial: "",
          startedAt: 0,
          answer: saved.answer,
          rating: saved.rating,
          ratingPending: false,
        })),
      );
      setLoad("ready");
    } catch (error) {
      if (mine !== generation.current || leftChat(error)) return;
      if (error instanceof HttpError && error.status === 404) {
        setLoad("gone");
        // Its row is stale too.
        useChatStore.getState().refreshHistory();
      } else {
        setLoad("failed");
      }
    }
  }

  // The history list and "New chat" ask through the shared store. `open` reads only refs and
  // state setters, so the first render's copy of it stays correct.
  const openRef = useRef(open);
  useEffect(
    () =>
      useChatStore.subscribe((state, previous) => {
        if (state.request !== previous.request) void openRef.current(state.request.id);
      }),
    [],
  );

  // Next.js keeps a page you leave. A request still running is stopped, so it never returns stuck.
  useEffect(
    () => () => {
      if (!controller.current) return;
      cancel();
      setTurns((all) =>
        all.map((turn) => (isBusy(turn) ? { ...turn, status: "stopped" as const } : turn)),
      );
    },
    [],
  );

  return {
    turns,
    load,
    disabled,
    busy: turns.some(isBusy),
    announcement,
    send,
    retry,
    stop,
    rate,
    reload: () => void open(conversationId.current ?? null),
    startNew: () => useChatStore.getState().show(null),
  };
}
