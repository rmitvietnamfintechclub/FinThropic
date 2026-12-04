import { Check, Copy, FileText, SearchX, ThumbsDown, ThumbsUp } from "lucide-react";
import type { ChatAnswerDto, ChatCitationDto } from "@/contracts/chat.dto";
import type { RatingDto } from "@/contracts/conversations.dto";
import { useCopyAnswer } from "../hooks/useCopyAnswer.hook";
import { Markdown } from "./Markdown";

/** ", page 3", ", section 4 Budget", or nothing when the reply does not say where. */
const placeOf = (citation: ChatCitationDto) => {
  const place = citation.label ?? (citation.page ? `page ${citation.page}` : "");
  return place ? `, ${place}` : "";
};

const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2";

/** The reply when nothing relevant was found: not an error, and it never has citations. */
function NotAvailable({ text }: { text: string }) {
  return (
    <div className="flex gap-3 rounded-2xl border border-neutral-300 bg-neutral-50 p-4">
      <SearchX aria-hidden className="mt-1 size-5 flex-none text-ink-muted" />
      <div className="flex flex-col gap-1 text-[0.9375rem] leading-7">
        <p>{text}</p>
        <p className="text-sm text-ink-muted">
          Try rephrasing your question or contact a club administrator.
        </p>
      </div>
    </div>
  );
}

const ACTION = `inline-grid size-11 cursor-pointer place-items-center rounded-full text-ink-muted hover:bg-neutral-100 hover:text-ink ${FOCUS}`;

/** Copies the answer, with its sources, to paste somewhere else. A tick shows for a moment. */
function CopyButton({ answer }: { answer: ChatAnswerDto }) {
  const { copied, copy } = useCopyAnswer(answer);
  return (
    <button type="button" aria-label="Copy answer" onClick={() => void copy()} className={ACTION}>
      {copied ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
    </button>
  );
}

function Rating({
  answer,
  rating,
  pending,
  onRate,
}: {
  answer: ChatAnswerDto;
  rating: RatingDto | null;
  pending: boolean;
  onRate: (rating: RatingDto) => void;
}) {
  // Not `disabled`: a disabled button drops the focus to the page once it is pressed.
  const done = pending || rating !== null;
  const choice = (value: RatingDto, label: string, Icon: typeof ThumbsUp) => (
    <button
      type="button"
      aria-label={label}
      aria-pressed={rating === value}
      aria-disabled={done}
      onClick={() => {
        if (!done) onRate(value);
      }}
      className={`inline-grid size-11 cursor-pointer place-items-center rounded-full text-ink-muted hover:bg-neutral-100 hover:text-ink aria-disabled:cursor-default aria-disabled:hover:bg-transparent aria-pressed:bg-brand-gold aria-pressed:text-on-gold aria-pressed:hover:bg-brand-gold ${FOCUS}`}
    >
      <Icon aria-hidden className="size-4" />
    </button>
  );
  return (
    <div className="flex items-center gap-1">
      <CopyButton answer={answer} />
      {choice("up", "Helpful answer", ThumbsUp)}
      {choice("down", "Unhelpful answer", ThumbsDown)}
      <p role="status" className="ml-2 flex items-center gap-1 text-sm text-ink-muted">
        {rating ? (
          <>
            <Check aria-hidden className="size-4" />
            Feedback submitted
          </>
        ) : null}
      </p>
    </div>
  );
}

export function AnswerView({
  answer,
  shownText,
  typing = false,
  fade = false,
  rating,
  ratingPending,
  openNumber,
  onCite,
  onRate,
}: {
  answer: ChatAnswerDto;
  /** The blocks shown so far; all of the text when left out. */
  shownText?: string;
  /** Still being revealed: the sources and the buttons wait until it is done. */
  typing?: boolean;
  /** Fade the blocks in as they are shown: the answer arrived in one piece in this visit. */
  fade?: boolean;
  rating: RatingDto | null;
  ratingPending: boolean;
  /** The citation of this answer whose source is open. */
  openNumber?: number;
  onCite: (citation: ChatCitationDto) => void;
  onRate: (rating: RatingDto) => void;
}) {
  const marker = (number: number) => {
    const citation = answer.citations.find((candidate) => candidate.number === number);
    if (!citation) return null;
    return (
      <button
        type="button"
        onClick={() => onCite(citation)}
        aria-label={`Open source ${number}`}
        className={`mx-0.5 cursor-pointer rounded px-1 align-baseline text-xs font-semibold underline underline-offset-2 hover:bg-brand-gold hover:text-on-gold ${FOCUS}`}
      >
        [{number}]
      </button>
    );
  };

  return (
    <div className="flex min-w-0 flex-col gap-3" aria-busy={typing}>
      {answer.outcome === "not_available" ? (
        <NotAvailable text={shownText ?? answer.text} />
      ) : (
        <Markdown source={shownText ?? answer.text} cite={marker} streaming={fade} />
      )}
      {!typing && answer.citations.length > 0 ? (
        <ul aria-label="Sources" className="flex flex-wrap gap-2">
          {answer.citations.map((citation) => (
            <li key={citation.number} className="max-w-full">
              <button
                type="button"
                onClick={() => onCite(citation)}
                aria-expanded={openNumber === citation.number}
                // Navy marks it as something to press, apart from the gold question. While its
                // source is open it has a gold ring.
                className={`flex min-h-11 max-w-full cursor-pointer items-center gap-2 rounded-2xl bg-brand-navy px-3.5 py-2 text-left text-sm font-medium text-on-navy hover:brightness-150 aria-expanded:shadow-[0_0_0_3px_var(--color-brand-gold)] ${FOCUS}`}
              >
                <FileText aria-hidden className="size-4 flex-none text-brand-gold" />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  [{citation.number}] {citation.documentName}
                  {placeOf(citation)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {typing ? null : (
        <Rating answer={answer} rating={rating} pending={ratingPending} onRate={onRate} />
      )}
    </div>
  );
}
