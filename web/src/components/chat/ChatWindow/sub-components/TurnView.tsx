import { CircleAlert, CircleStop, PowerOff, RotateCcw, Unplug } from "lucide-react";
import type { ReactNode } from "react";
import ThoughtLine from "./ThoughtLine";
import type { ChatCitationDto } from "@/contracts/chat.dto";
import type { RatingDto } from "@/contracts/conversations.dto";
import type { Turn, TurnError } from "../hooks/useChatWindow.hook";
import { useBlockReveal } from "../hooks/useBlockReveal.hook";
import { AnswerView } from "./AnswerView";
import { Markdown } from "./Markdown";

/** A failure never uses the "not in the documents" words: the answer may well be there. */
function errorText(error: TurnError): string {
  if (error.kind === "unavailable") return "The assistant cannot answer right now. Try again.";
  if (error.kind === "limit") {
    return error.retryAfterSeconds
      ? `Too many questions. Try again in ${error.retryAfterSeconds} seconds.`
      : "Too many questions. Wait a moment and try again.";
  }
  return "Something went wrong. Try again.";
}

function Notice({
  icon: Icon,
  danger = false,
  onRetry,
  retryDisabled,
  children,
}: {
  icon: typeof CircleAlert;
  danger?: boolean;
  onRetry?: () => void;
  retryDisabled?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={`flex flex-col items-start gap-2 rounded-2xl border p-4 ${danger ? "border-danger" : "border-neutral-300"}`}
    >
      <div className="flex gap-3">
        <Icon
          aria-hidden
          className={`mt-1 size-5 flex-none ${danger ? "text-danger" : "text-ink-muted"}`}
        />
        <div className="flex flex-col gap-1 text-[0.9375rem] leading-7">{children}</div>
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          disabled={retryDisabled}
          className="ml-8 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-neutral-500 px-4 text-sm font-medium outline-none hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 disabled:cursor-default disabled:opacity-50"
        >
          <RotateCcw aria-hidden className="size-4" />
          Retry
        </button>
      ) : null}
    </div>
  );
}

export function TurnView({
  turn,
  busy,
  openNumber,
  onRetry,
  onCite,
  onRate,
}: {
  turn: Turn;
  /** Another question is running, so retrying must wait. */
  busy: boolean;
  openNumber?: number;
  onRetry: () => void;
  onCite: (citation: ChatCitationDto) => void;
  onRate: (rating: RatingDto) => void;
}) {
  const working = turn.status === "waiting" || turn.status === "streaming";
  // An answer that just arrived is shown a block at a time, from where a stream had got to.
  const typed = useBlockReveal(turn.answer?.text ?? "", turn.partial.length, turn.live === true);
  return (
    <li className="flex flex-col gap-4">
      <div className="max-w-[85%] self-end rounded-3xl rounded-br-lg bg-brand-gold px-4 py-2.5 text-[0.9375rem] leading-7 [overflow-wrap:anywhere] whitespace-pre-wrap text-on-gold">
        <span className="sr-only">You asked: </span>
        {turn.question}
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <h2 className="sr-only">FinThropic</h2>
        {turn.status === "waiting" ? (
          <ThoughtLine
            label="Searching club documents…"
            doneLabel=""
            working
            startedAt={turn.startedAt}
          />
        ) : null}
        {turn.status === "streaming" ? (
          <ThoughtLine
            label="Writing the answer…"
            doneLabel=""
            working
            startedAt={turn.startedAt}
          />
        ) : null}
        {turn.status === "done" && turn.seconds !== undefined ? (
          <ThoughtLine
            label=""
            doneLabel={turn.answer?.outcome === "not_available" ? "Searched for" : "Answered in"}
            working={false}
            seconds={turn.seconds}
          />
        ) : null}

        {(working || turn.status === "broken" || turn.status === "stopped") && turn.partial ? (
          <Markdown source={turn.partial} streaming={working} />
        ) : null}

        {turn.status === "done" && turn.answer ? (
          <AnswerView
            answer={turn.answer}
            shownText={typed.shown}
            typing={typed.typing}
            // Fades in only when it arrived whole. One that was streamed is already on screen, so
            // the same text would not fade in a second time.
            fade={turn.live === true && turn.partial.length === 0}
            rating={turn.rating}
            ratingPending={turn.ratingPending}
            openNumber={openNumber}
            onCite={onCite}
            onRate={onRate}
          />
        ) : null}

        {turn.status === "error" && turn.error ? (
          <Notice icon={CircleAlert} danger onRetry={onRetry} retryDisabled={busy}>
            <p>{errorText(turn.error)}</p>
            {turn.error.requestId ? (
              <p className="text-sm [overflow-wrap:anywhere] text-ink-muted">
                Request ID: {turn.error.requestId}
              </p>
            ) : null}
          </Notice>
        ) : null}
        {turn.status === "broken" ? (
          <Notice icon={Unplug} danger onRetry={onRetry} retryDisabled={busy}>
            <p>The connection was interrupted. This answer is incomplete.</p>
          </Notice>
        ) : null}
        {turn.status === "stopped" ? (
          <Notice icon={CircleStop} onRetry={onRetry} retryDisabled={busy}>
            <p>You stopped this answer.</p>
          </Notice>
        ) : null}
        {turn.status === "disabled" ? (
          <Notice icon={PowerOff}>
            <p>Chat is temporarily switched off. Please try again later.</p>
          </Notice>
        ) : null}
      </div>
    </li>
  );
}
