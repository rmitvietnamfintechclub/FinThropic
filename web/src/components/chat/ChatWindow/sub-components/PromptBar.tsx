"use client";

// Adapted from React Bits "Prompt Bar" (https://reactbits.dev), MIT + Commons Clause, see
// THIRD_PARTY_NOTICES.md. Kept: the one rounded box, the growing text field, and the send button
// whose arrow turns into a stop square. Removed: sources, slash commands, model and effort
// pickers, attachments, dictation and sparks (FinThropic has none of those), and the motion and
// icon packages. Added: a length limit with a counter, and Enter is ignored while an input method
// is composing (Vietnamese typing).

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

const LINE = 24;
const MORPH_MS = 240;
const ARROW_UP = [12, 4.5, 18.5, 11, 14.25, 11, 14.25, 19.5, 9.75, 19.5, 9.75, 11, 5.5, 11];
const SQUARE = [12, 6, 18, 6, 18, 12, 18, 18, 6, 18, 6, 12, 6, 6];

const pathAt = (t: number) => {
  let d = "";
  for (let i = 0; i < ARROW_UP.length; i += 2) {
    const x = ARROW_UP[i] + (SQUARE[i] - ARROW_UP[i]) * t;
    const y = ARROW_UP[i + 1] + (SQUARE[i + 1] - ARROW_UP[i + 1]) * t;
    d += `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`;
  }
  return `${d}Z`;
};

function SendGlyph({ busy }: { busy: boolean }) {
  const pathRef = useRef<SVGPathElement>(null);
  const progress = useRef(0);
  // The first shape only. Later shapes are drawn on the element, so React never resets them.
  const [first] = useState(() => pathAt(busy ? 1 : 0));

  useEffect(() => {
    const target = busy ? 1 : 0;
    const from = progress.current;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const startedAt = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const k = reduce ? 1 : Math.min(1, (now - startedAt) / MORPH_MS);
      const eased = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
      progress.current = from + (target - from) * eased;
      pathRef.current?.setAttribute("d", pathAt(progress.current));
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [busy]);

  return (
    <svg
      className="block size-4"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
    >
      <path ref={pathRef} d={first} />
    </svg>
  );
}

export interface PromptBarProps {
  /** The name of the text field, for screen readers. The placeholder is not a label. */
  label: string;
  placeholder: string;
  /** A request is running: the button stops it, and nothing new can be sent. */
  busy?: boolean;
  disabled?: boolean;
  /** Typing stays possible, but nothing can be sent for the moment. */
  sendBlocked?: boolean;
  maxLength: number;
  maxRows?: number;
  /** The trimmed text. Never called with an empty one. */
  onSend: (text: string) => void;
  onStop?: () => void;
}

export default function PromptBar({
  label,
  placeholder,
  busy = false,
  disabled = false,
  sendBlocked = false,
  maxLength,
  maxRows = 6,
  onSend,
  onStop,
}: PromptBarProps) {
  const id = useId();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState("");
  const canSend = !disabled && !sendBlocked && draft.trim().length > 0;
  const armed = busy || canSend;
  const nearLimit = draft.length >= maxLength * 0.8;

  useLayoutEffect(() => {
    const field = inputRef.current;
    if (!field) return;
    field.style.height = "0px";
    const max = LINE * maxRows;
    field.style.height = `${Math.max(LINE, Math.min(field.scrollHeight, max))}px`;
    field.style.overflowY = field.scrollHeight > max ? "auto" : "hidden";
  }, [draft, maxRows]);

  function send() {
    if (!canSend || busy) return;
    onSend(draft.trim());
    setDraft("");
    inputRef.current?.focus({ preventScroll: true });
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    send();
  }

  return (
    <div
      className="flex w-full cursor-text flex-col gap-2 rounded-3xl border border-neutral-500 bg-surface p-3 shadow-[0_8px_24px_-16px_rgba(0,0,0,0.35)] focus-within:border-ink focus-within:ring-1 focus-within:ring-ink data-[disabled]:cursor-default data-[disabled]:bg-neutral-100"
      data-disabled={disabled ? "" : undefined}
      onClick={() => inputRef.current?.focus({ preventScroll: true })}
    >
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <textarea
        id={id}
        ref={inputRef}
        rows={1}
        value={draft}
        maxLength={maxLength}
        disabled={disabled}
        placeholder={placeholder}
        aria-describedby={nearLimit ? `${id}-count` : undefined}
        // 16 px, so phones do not zoom in when the field is tapped.
        className="block w-full resize-none border-0 bg-transparent px-1 text-base leading-6 [overflow-wrap:anywhere] text-ink outline-none placeholder:text-ink-muted disabled:cursor-default"
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className="flex items-center justify-between gap-3">
        <p className="px-1 text-xs text-ink-muted">
          {nearLimit ? (
            <span id={`${id}-count`}>
              {draft.length} of {maxLength} characters
            </span>
          ) : null}
        </p>
        <button
          type="button"
          aria-label={busy ? "Stop" : "Send"}
          disabled={!armed}
          className="inline-grid size-11 flex-none cursor-pointer touch-manipulation place-items-center rounded-full bg-brand-navy text-on-navy transition-transform duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 active:scale-95 disabled:cursor-default disabled:bg-neutral-200 disabled:text-neutral-500 motion-reduce:transition-none motion-reduce:active:scale-100"
          // Keeps the keyboard open on phones while pressing the button.
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            event.stopPropagation();
            if (busy) onStop?.();
            else send();
          }}
        >
          <SendGlyph busy={busy} />
        </button>
      </div>
    </div>
  );
}
